// Verificação isolada dos CSVs oficiais: não abre conexões com bancos externos.
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { config as dotenv } from 'dotenv';

const root = fileURLToPath(new URL('../../', import.meta.url));
dotenv({ path: resolve(root, '.env'), quiet: true });
const output = resolve(root, process.env.CSV_VERIFY_REPORT || '.cache/full-csv-verification.json');

if (isMainThread) {
  const started = Date.now();
  const worker = new Worker(new URL(import.meta.url));
  const events = [];
  const timer = setTimeout(() => {
    console.error('Verificação interrompida após 10 minutos. Confira a última etapa registrada.');
    void worker.terminate();
    process.exitCode = 1;
  }, 10 * 60 * 1000);
  worker.on('message', event => {
    events.push(event);
    console.log(JSON.stringify(event));
  });
  worker.on('error', error => {
    events.push({ error: error.message });
    console.error(error.message);
    process.exitCode = 1;
  });
  worker.on('exit', async code => {
    clearTimeout(timer);
    if (code !== 0) process.exitCode = 1;
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, JSON.stringify({ success: code === 0 && !process.exitCode, elapsed_ms: Date.now() - started, checked_at: new Date().toISOString(), events }, null, 2) + '\n');
    console.log(`Evidências: ${output}`);
  });
} else {
  const { PGlite } = await import('@electric-sql/pglite');
  const { parse } = await import('csv-parse/sync');
  const { preflightCsv } = await import('./run-hop.mjs');
  const db = new PGlite();
  const report = (stage, data = {}) => parentPort.postMessage({ stage, ...data });
  const run = async (stage, action) => {
    report(`${stage}:start`);
    const started = Date.now();
    const data = await action();
    report(stage, { elapsed_ms: Date.now() - started, ...data });
    return data;
  };
  try {
    const csvDir = resolve(root, process.env.CSV_DIR || 'etl/data');
    await run('preflight', async () => ({ files: await preflightCsv(csvDir) }));
    const manifest = JSON.parse(await readFile(resolve(csvDir, 'manifest.json'), 'utf8'));
    await run('schema', async () => {
      for (const file of ['schema.sql', 'staging.sql']) await db.exec(await readFile(resolve(root, 'warehouse', file), 'utf8'));
      return {};
    });
    for (const name of ['departamentos.csv', 'disciplinas.csv', 'professores.csv', ...Array.from({ length: 7 }, (_, i) => `turmas-${2020 + i}.csv`)]) {
      await run(`staging:${name}`, async () => {
        const spec = manifest.find(entry => entry.file === name);
        if (!spec) throw new Error(`CSV obrigatório ausente no manifest: ${name}`);
        const content = await readFile(resolve(csvDir, name), 'utf8');
        const hash = createHash('sha256').update(content).digest('hex');
        if (hash !== spec.sha256.toLowerCase()) throw new Error(`Hash do CSV diverge do manifest: ${name}`);
        const rows = parse(content, { columns: true, bom: true, delimiter: spec.delimiter || ',', skip_empty_lines: true });
        for (let offset = 0; offset < rows.length; offset += 2000) {
          await db.query("INSERT INTO dw.staging_raw(fonte,entidade,payload) SELECT 'CSV_UFS',$1,value::text FROM jsonb_array_elements($2::jsonb)", [spec.entity, JSON.stringify(rows.slice(offset, offset + 2000))]);
        }
        return { rows: rows.length, sha256: hash };
      });
    }
    await db.exec('ANALYZE dw.staging_raw');
    for (const name of ['dim_departamento', 'dim_professor', 'dim_disciplina', 'dim_semestre', 'fato_turma']) {
      await run(`load:${name}`, async () => {
        await db.exec(await readFile(resolve(root, 'warehouse', `load-${name}.sql`), 'utf8'));
        return { rows: Number((await db.query(`SELECT count(*) n FROM dw.${name}`)).rows[0].n) };
      });
    }
    await run('validation', async () => {
      const count = async sql => Number((await db.query(sql)).rows[0].n);
      const result = {
        facts: await count('SELECT count(*) n FROM dw.fato_turma'),
        classes: await count('SELECT count(DISTINCT chave_turma) n FROM dw.fato_turma'),
        duplicate_grain: await count('SELECT count(*) n FROM (SELECT chave_turma,sk_professor FROM dw.fato_turma GROUP BY 1,2 HAVING count(*)>1) x'),
        invalid_metrics: await count('SELECT count(*) n FROM dw.fato_turma WHERE numero_aprovados+numero_reprovados>numero_discentes_matriculados'),
        invented_csv_grades: await count("SELECT count(*) n FROM dw.fato_turma WHERE fonte_origem='CSV_UFS' AND (media_notas IS NOT NULL OR numero_aprovados IS NOT NULL OR numero_reprovados IS NOT NULL)"),
        out_of_range: await count('SELECT count(*) n FROM dw.fato_turma f JOIN dw.dim_semestre s USING(sk_semestre) WHERE s.ano NOT BETWEEN 2020 AND 2026'),
        broken_foreign_keys: await count('SELECT count(*) n FROM dw.fato_turma f LEFT JOIN dw.dim_professor p USING(sk_professor) LEFT JOIN dw.dim_disciplina d USING(sk_disciplina) LEFT JOIN dw.dim_departamento u USING(sk_departamento) LEFT JOIN dw.dim_semestre s USING(sk_semestre) WHERE p.sk_professor IS NULL OR d.sk_disciplina IS NULL OR u.sk_departamento IS NULL OR s.sk_semestre IS NULL'),
      };
      if (!result.facts || !result.classes) throw new Error(`Carga vazia: ${JSON.stringify(result)}`);
      for (const [key, value] of Object.entries(result)) if (!['facts', 'classes'].includes(key) && value !== 0) throw new Error(`Falha de validação: ${key}=${value}`);
      const byYear = (await db.query('SELECT s.ano,count(*) fatos,count(DISTINCT f.chave_turma) turmas FROM dw.fato_turma f JOIN dw.dim_semestre s USING(sk_semestre) GROUP BY s.ano ORDER BY s.ano')).rows;
      return { ...result, by_year: byYear };
    });
    report('complete', { success: true });
  } finally {
    await db.close();
  }
}

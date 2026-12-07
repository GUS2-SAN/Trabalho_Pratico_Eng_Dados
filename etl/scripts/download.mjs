import 'dotenv/config';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { parse } from 'csv-parse/sync';

const root = fileURLToPath(new URL('../../', import.meta.url));
const base = 'https://dados.ufs.br';
const datasets = { unidades_academicas: ['departamentos', 'departamento'], componentes_curriculares: ['disciplinas', 'disciplina'], docentes: ['professores', 'professor'], turmas: ['turmas', 'turma'] };

export function selectResources(dataset, resources) {
  if (!datasets[dataset] || !Array.isArray(resources)) throw new Error(`Catálogo inválido: ${dataset}.`);
  const [name, entity] = datasets[dataset];
  const csv = resources.filter(resource => String(resource.format).trim().toLowerCase() === 'csv');
  const grouped = new Map();
  for (const resource of csv) {
    let file = `${name}.csv`;
    if (dataset === 'turmas') {
      const years = [...new Set(String(resource.name).match(/(?<!\d)202[0-6](?!\d)/g) ?? [])];
      if (years.length === 0) continue;
      if (years.length !== 1) throw new Error('Recurso de turmas com ano ambíguo no catálogo.');
      file = `turmas-${years[0]}.csv`;
    }
    if (grouped.has(file)) throw new Error(`Catálogo ambíguo: mais de um recurso CSV para ${file}. Nenhum será escolhido silenciosamente.`);
    if (typeof resource.url !== 'string' || !resource.url) throw new Error(`URL ausente no recurso ${file}.`);
    grouped.set(file, { file, entity, resource });
  }
  const expected = dataset === 'turmas' ? Array.from({ length: 7 }, (_, index) => `turmas-${2020 + index}.csv`) : [`${name}.csv`];
  for (const file of expected) if (!grouped.has(file)) throw new Error(`CSV obrigatório ausente no catálogo: ${file}.`);
  return expected.map(file => grouped.get(file));
}

export function prepareCsv(bytes, spec) {
  let text, encoding = 'utf8';
  try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
  catch { text = Buffer.from(bytes).toString('latin1'); encoding = 'latin1'; }
  const firstLine = text.replace(/^\uFEFF/, '').split(/\r?\n/)[0];
  const delimiter = (firstLine.match(/;/g) ?? []).length > (firstLine.match(/,/g) ?? []).length ? ';' : ',';
  const headers = parse(firstLine, { delimiter, bom: true })[0];
  if (delimiter !== spec.delimiter || JSON.stringify(headers) !== JSON.stringify(spec.headers)) {
    throw new Error(`Layout oficial divergente em ${spec.file}; arquivo não foi sobrescrito. Revise csv-layout.json e regenere os pipelines antes de preparar a carga.`);
  }
  return { text, original_encoding: encoding, delimiter, headers, sha256: createHash('sha256').update(text, 'utf8').digest('hex') };
}

export async function downloadCsv({ directory = resolve(root, process.env.CSV_DIR || 'etl/data'), fetcher = fetch } = {}) {
  const layout = JSON.parse(await readFile(resolve(root, 'etl/config/csv-layout.json'), 'utf8'));
  const sources = [];
  // Resolve ambiguities across every catalog before downloading/writing CSV files.
  for (const dataset of Object.keys(datasets)) {
    const response = await fetcher(`${base}/api/3/action/package_show?id=${dataset}`, { signal: AbortSignal.timeout(90000) });
    if (!response.ok) throw new Error(`Catálogo ${dataset}: HTTP ${response.status}. Consulte ${base}/group/ensino`);
    const catalog = await response.json();
    if (!catalog.success) throw new Error(`Catálogo indisponível: ${dataset}.`);
    sources.push(...selectResources(dataset, catalog.result?.resources));
  }
  await mkdir(directory, { recursive: true });
  const manifest = [];
  for (const { file, entity, resource } of sources) {
    const response = await fetcher(resource.url, { signal: AbortSignal.timeout(180000) });
    if (!response.ok) throw new Error(`${file}: HTTP ${response.status}.`);
    const bytes = Buffer.from(await response.arrayBuffer());
    const spec = layout.find(item => item.file === file && item.entity === entity);
    if (!spec) throw new Error(`Recurso sem layout versionado: ${file}.`);
    const prepared = prepareCsv(bytes, spec);
    // Only validated contents are written; a failed later download leaves a hash
    // mismatch with the old manifest, which preflight refuses before the ETL.
    await writeFile(resolve(directory, file), prepared.text, 'utf8');
    const { text: _text, ...metadata } = prepared;
    manifest.push({ file, entity, url: resource.url, resource_id: resource.id, downloaded_at: new Date().toISOString(), ...metadata });
    console.log(`${file}: ${bytes.length} bytes; campos ${prepared.headers.join(', ')}`);
  }
  await writeFile(resolve(directory, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`Fontes oficiais preparadas em ${directory}`);
  return manifest;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  downloadCsv().catch(error => { console.error(error.message); process.exitCode = 1; });
}

import 'dotenv/config';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { parse } from 'csv-parse/sync';

const base = 'https://dados.ufs.br';
const dir = resolve(process.env.CSV_DIR || 'etl/data');
const manifest = [];
await mkdir(dir,{recursive:true});
for (const [dataset,name] of [['unidades_academicas','departamentos'],['componentes_curriculares','disciplinas'],['docentes','professores'],['turmas','turmas']]) {
  const res = await fetch(`${base}/api/3/action/package_show?id=${dataset}`,{signal:AbortSignal.timeout(90000)});
  if (!res.ok) throw new Error(`Catálogo ${dataset}: HTTP ${res.status}. Consulte ${base}/group/ensino`);
  const catalog = await res.json();
  if (!catalog.success) throw new Error(`Catálogo indisponível: ${dataset}`);
  const resources = catalog.result.resources.filter(r => String(r.format).toLowerCase()==='csv' &&
    (dataset!=='turmas' || /202[0-6]/.test(r.name)));
  if (!resources.length) throw new Error(`Nenhum CSV para ${dataset}`);
  if (dataset==='turmas') for (let y=2020;y<=2026;y++) if (!resources.some(r=>r.name.includes(String(y)))) throw new Error(`CSV de turmas ${y} ausente no catálogo`);
  for (const resource of resources) {
    const response = await fetch(resource.url,{signal:AbortSignal.timeout(180000)});
    if (!response.ok) throw new Error(`${resource.name}: HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    let text = bytes.toString('utf8');
    const encoding = text.includes('\uFFFD') ? 'latin1' : 'utf8';
    if (encoding==='latin1') text=bytes.toString('latin1');
    const firstLine = text.replace(/^\uFEFF/,'').split(/\r?\n/)[0];
    const delimiter = (firstLine.match(/;/g)||[]).length > (firstLine.match(/,/g)||[]).length ? ';' : ',';
    const headers=parse(firstLine,{delimiter,bom:true})[0];
    const year=name==='turmas'?resource.name.match(/202[0-6]/)[0]:null;
    const file=year?`turmas-${year}.csv`:`${name}.csv`;
    // Padroniza apenas encoding. Conteúdo dos campos e delimitador permanecem oficiais.
    await writeFile(resolve(dir,file),text,'utf8');
    manifest.push({file,entity:{departamentos:'departamento',disciplinas:'disciplina',professores:'professor',turmas:'turma'}[name],url:resource.url,resource_id:resource.id,downloaded_at:new Date().toISOString(),original_encoding:encoding,delimiter,headers,sha256:createHash('sha256').update(text).digest('hex')});
    console.log(`${file}: ${bytes.length} bytes; campos ${headers.join(', ')}`);
  }
}
await writeFile(resolve(dir,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
console.log(`Fontes oficiais preparadas em ${dir}`);

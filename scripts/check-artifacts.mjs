import { readFile, readdir, access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

const sql=await readFile('database/relational/universidade.sql');
const seed=JSON.parse(await readFile('database/nosql/seed-data.json','utf8'));
assert.equal(createHash('sha256').update(sql).digest('hex'),seed.source_sha256,'O dump oficial foi alterado; restaure-o antes de gerar novos dados.');
for(const legacy of ['backend','backend_noSQL','front-end','codigo.sql','codigoNoSQL.txt','Parte3.zip']) {
 let found=false;try{await access(legacy);found=true;}catch{}
 assert.equal(found,false,`Estrutura antiga ainda presente: ${legacy}`);
}
const scripts=await readdir('scripts');
for(const file of [...scripts.filter(f=>f.endsWith('.mjs')).map(f=>resolve('scripts',f)),...(await readdir('etl/scripts')).filter(f=>f.endsWith('.mjs')).map(f=>resolve('etl/scripts',f))]){
 const result=spawnSync(process.execPath,['--check',file],{encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);
}
const generated=spawnSync(process.execPath,['etl/scripts/generate-hop.mjs','--check'],{stdio:'inherit'});
assert.equal(generated.status,0,'Regere os pipelines: npm run etl:generate');
for(const name of await readdir('etl/pipelines')){
 const content=await readFile(`etl/pipelines/${name}`,'utf8');
 assert.doesNotMatch(content,/[A-Z]:[\\/](?:Users|home)[\\/]|\/home\/[^$]/i,`Caminho pessoal em ${name}`);
 assert.doesNotMatch(content,/<type>(?:Shell|ExecProcess)<\/type>/,`Pipeline ${name} deve usar transforms nativos.`);
}
console.log('SQL oficial, scripts, estrutura e artefatos Hop verificados.');

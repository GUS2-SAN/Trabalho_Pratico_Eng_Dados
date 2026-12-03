import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,writeFile,rm,readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseMongoUri,preflightCsv } from '../etl/scripts/run-hop.mjs';

test('Hop interpreta URI Mongo com senha escapada, authSource e TLS',()=>{
 const r=parseMongoUri('mongodb+srv://leitor:p%40ss%3Aword@cluster.example/universidade?authSource=admin');
 assert.equal(r.MONGO_USER,'leitor');assert.equal(r.MONGO_PASSWORD,'p@ss:word');
 assert.equal(r.MONGO_HOST,'cluster.example');assert.equal(r.MONGO_DATABASE,'universidade');
 assert.equal(r.MONGO_CONNECTION,'mongo-atlas');assert.equal(r.MONGO_AUTH_DATABASE,'admin');
 assert.equal(parseMongoUri('mongodb://localhost:27018/universidade?tls=true').MONGO_CONNECTION,'mongo-tls');
 assert.throws(()=>parseMongoUri('https://invalid'),/MONGO_URI/);
});

test('pré-carga recusa CSV ausente ou cabeçalho divergente antes de limpar staging',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'ufs-hop-'));
 try{
  await assert.rejects(preflightCsv(directory),/ausente/);
  const layout=JSON.parse(await readFile('etl/config/csv-layout.json','utf8'));
  for(const spec of layout)await writeFile(join(directory,spec.file),spec.headers.join(spec.delimiter)+'\n');
  assert.equal(await preflightCsv(directory),10);
  await writeFile(join(directory,layout[0].file),'coluna_errada\n');
  await assert.rejects(preflightCsv(directory),/Cabeçalho divergente/);
 }finally{await rm(directory,{recursive:true,force:true});}
});

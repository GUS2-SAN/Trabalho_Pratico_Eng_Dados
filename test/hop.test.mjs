import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,writeFile,rm,readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { parseMongoUri,preflightCsv,mongoEnvironment } from '../etl/scripts/run-hop.mjs';
import { selectResources,prepareCsv,downloadCsv } from '../etl/scripts/download.mjs';

test('Hop interpreta URI Mongo com senha escapada, authSource e TLS',()=>{
 const r=parseMongoUri('mongodb+srv://leitor:p%40ss%3Aword@cluster.example/universidade?authSource=admin');
 assert.equal(r.MONGO_USER,'leitor');assert.equal(r.MONGO_PASSWORD,'p@ss:word');
 assert.equal(r.MONGO_HOST,'cluster.example');assert.equal(r.MONGO_DATABASE,'universidade');
 assert.equal(r.MONGO_CONNECTION,'mongo-atlas');assert.equal(r.MONGO_AUTH_DATABASE,'admin');
 assert.equal(parseMongoUri('mongodb://localhost:27018/universidade?tls=true').MONGO_CONNECTION,'mongo-tls');
 assert.equal(parseMongoUri('mongodb://localhost/universidade?TLS=true&AUTHSOURCE=admin').MONGO_CONNECTION,'mongo-tls');
 assert.throws(()=>parseMongoUri('https://invalid'),/MONGO_URI/);
});

test('URI Mongo recusa opções não representadas e conflitos sem expor credenciais',()=>{
 for(const option of ['replicaSet=rs0','tlsCAFile=ca.pem','readPreference=secondary','authMechanism=SCRAM-SHA-1','connectTimeoutMS=1','retryWrites=true']){
  const uri=`mongodb://user:segredo%40oculto@localhost/db?${option}`;
  assert.throws(()=>parseMongoUri(uri),error=>!error.message.includes('segredo')&&/opção/.test(error.message));
 }
 for(const uri of ['mongodb://localhost/db?tls=true&TLS=false','mongodb://localhost/db?tls=true&ssl=true','mongodb://localhost/db?tls=1','mongodb+srv://cluster.example/db?tls=false','mongodb+srv://user:secret@cluster.example/db'])assert.throws(()=>parseMongoUri(uri));
 assert.throws(()=>mongoEnvironment({MONGO_URI:'mongodb://localhost/db?tls=true',MONGO_CONNECTION:'mongo'}),/conflita/);
 assert.equal(mongoEnvironment({MONGO_URI:'mongodb://localhost/db?tls=true'}).MONGO_CONNECTION,'mongo-tls');
});

test('pré-carga recusa CSV ausente ou cabeçalho divergente antes de limpar staging',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'ufs-hop-'));
 try{
  await assert.rejects(preflightCsv(directory),/manifest.json ausente/);
  const layout=JSON.parse(await readFile('etl/config/csv-layout.json','utf8'));
  const manifest=[];
  for(const spec of layout){const content=spec.headers.join(spec.delimiter)+'\n';await writeFile(join(directory,spec.file),content);manifest.push({...spec,sha256:createHash('sha256').update(content).digest('hex')});}
  await writeFile(join(directory,'manifest.json'),JSON.stringify(manifest));
  assert.equal(await preflightCsv(directory),10);
  await writeFile(join(directory,layout[0].file),layout[0].headers.join(layout[0].delimiter)+'\nconteudo_adulterado\n');
  await assert.rejects(preflightCsv(directory),/Hash SHA256 divergente/);
  await writeFile(join(directory,layout[0].file),'coluna_errada\n');
  await assert.rejects(preflightCsv(directory),/Cabeçalho divergente/);
  await writeFile(join(directory,layout[0].file),layout[0].headers.join(layout[0].delimiter)+'\n');
  await writeFile(join(directory,'manifest.json'),JSON.stringify([...manifest,manifest[0]]));
  await assert.rejects(preflightCsv(directory),/duplicado/);
  delete manifest[0].sha256;
  await writeFile(join(directory,'manifest.json'),JSON.stringify(manifest));
  await assert.rejects(preflightCsv(directory),/SHA256 ausente/);
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('download não escolhe recurso ambíguo nem sobrescreve arquivo quando o layout mudou',async()=>{
 const resource={format:'CSV',name:'Unidades',url:'https://dados.ufs.br/file.csv'};
 assert.throws(()=>selectResources('unidades_academicas',[resource,{...resource,url:'https://dados.ufs.br/other.csv'}]),/ambíguo/);
 const years=Array.from({length:7},(_,i)=>({...resource,name:`Turmas ${2020+i}`}));
 assert.equal(selectResources('turmas',years).length,7);
 assert.throws(()=>selectResources('turmas',[...years,years[0]]),/ambíguo/);
 assert.throws(()=>selectResources('turmas',years.slice(1)),/ausente/);
 const spec=JSON.parse(await readFile('etl/config/csv-layout.json','utf8'))[0];
 assert.throws(()=>prepareCsv(Buffer.from('cabecalho_errado\n'),spec),/não foi sobrescrito/);
 const prepared=prepareCsv(Buffer.from(spec.headers.join(',')+'\n\uFFFD\n'),spec);
 assert.equal(prepared.original_encoding,'utf8');
 const directory=await mkdtemp(join(tmpdir(),'ufs-download-'));
 try{
  await writeFile(join(directory,spec.file),'arquivo anterior');
  const fetcher=async url=>({ok:true,json:async()=>({success:true,result:{resources:url.includes('id=turmas')?years:[resource]}}),arrayBuffer:async()=>Buffer.from('cabecalho_errado\n')});
  await assert.rejects(downloadCsv({directory,fetcher}),/não foi sobrescrito/);
  assert.equal(await readFile(join(directory,spec.file),'utf8'),'arquivo anterior');
 }finally{await rm(directory,{recursive:true,force:true});}
});

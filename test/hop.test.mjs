import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,writeFile,rm,readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { parseMongoUri,preflightCsv,mongoEnvironment,prepareMongoTls } from '../etl/scripts/run-hop.mjs';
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

test('Hop usa override explícito sem alterar a URI nativa nem ignorar opções ou conflitos',()=>{
 const native='mongodb://api:secret@localhost:37017/atividade2?authSource=admin&replicaSet=ufs&directConnection=true&tlsCAFile=ca.pem';
 const environment={MONGO_URI:native,HOP_MONGO_URI:'mongodb://leitor:p%40ss@localhost:37017/atividade2?authSource=admin&tls=true'};
 const parsed=mongoEnvironment(environment);
 assert.equal(parsed.MONGO_HOST,'localhost');assert.equal(parsed.MONGO_PORT,'37017');
 assert.equal(parsed.MONGO_DATABASE,'atividade2');assert.equal(parsed.MONGO_AUTH_DATABASE,'admin');
 assert.equal(parsed.MONGO_USER,'leitor');assert.equal(parsed.MONGO_PASSWORD,'p@ss');assert.equal(parsed.MONGO_CONNECTION,'mongo-tls');
 assert.equal(environment.MONGO_URI,native);
 assert.throws(()=>mongoEnvironment({MONGO_URI:native}),/opção/);
 assert.throws(()=>mongoEnvironment({...environment,MONGO_HOST:'other.example'}),error=>/conflita com HOP_MONGO_URI/.test(error.message)&&!error.message.includes('p@ss'));
 assert.throws(()=>mongoEnvironment({...environment,HOP_MONGO_URI:environment.HOP_MONGO_URI+'&directConnection=true'}),/opção/);
});

test('CA Mongo exige TLS, arquivo PEM público e rejeita chave privada antes de invocar keytool',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'ufs-hop-ca-'));
 const ca=join(directory,'ca.pem');
 const environment={MONGO_URI:'mongodb://localhost/db?tls=true',MONGO_TLS_CA:ca};
 try{
  await assert.rejects(prepareMongoTls(environment,directory,{checkOnly:true}),/PEM de CA pública legível/);
  await assert.rejects(prepareMongoTls({...environment,MONGO_URI:'mongodb://localhost/db'},directory,{checkOnly:true}),/TLS ativo/);
  await writeFile(ca,['-----BEGIN','PRIVATE KEY-----\nnot-a-key\n-----END PRIVATE KEY-----'].join(' '));
  await assert.rejects(prepareMongoTls(environment,directory,{checkOnly:true}),/chave privada/);
  await writeFile(ca,'not a PEM certificate');
  await assert.rejects(prepareMongoTls(environment,directory,{checkOnly:true}),/somente certificados PEM/);
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('keytool real cria PKCS12 somente com CA pública e limpeza remove o truststore temporário',async context=>{
 const home=process.env.HOP_JAVA_HOME||process.env.JAVA_HOME;
 const tool=home?join(home,'bin',process.platform==='win32'?'keytool.exe':'keytool'):'keytool';
 const execute=promisify(execFile);
 const options={windowsHide:true,encoding:'utf8'};
 try{await execute(tool,['-help'],options);}catch(error){if(error.code==='ENOENT'&&!home){context.skip('Configure HOP_JAVA_HOME/JAVA_HOME ou keytool no PATH para a prova PKCS12 real.');return;}throw error;}
 const directory=await mkdtemp(join(tmpdir(),'ufs-hop-keytool-'));
 const ca=join(directory,'public-ca.pem');const keyStore=join(directory,'test-private.p12');const cache=join(directory,'hop launch');
 let prepared;
 try{
  await execute(tool,['-genkeypair','-alias','test-ca','-keyalg','RSA','-keysize','2048','-dname','CN=UFS Test CA','-ext','bc=ca:true','-validity','2',
   '-keystore',keyStore,'-storetype','PKCS12','-storepass','temporary-test-password','-keypass','temporary-test-password'],options);
  await execute(tool,['-exportcert','-rfc','-alias','test-ca','-keystore',keyStore,'-storepass','temporary-test-password','-file',ca],options);
  const environment={...process.env,HOP_MONGO_URI:'mongodb://localhost:37017/db?tls=true',MONGO_TLS_CA:ca};
  for(const name of ['MONGO_HOST','MONGO_PORT','MONGO_DATABASE','MONGO_USER','MONGO_PASSWORD','MONGO_AUTH_DATABASE','MONGO_CONNECTION'])delete environment[name];
  const checked=await prepareMongoTls(environment,cache,{checkOnly:true});
  assert.deepEqual(checked.javaArgs,[]);assert.equal(existsSync(cache),false,'--check não inicia keytool nem cria arquivos');
  prepared=await prepareMongoTls(environment,cache);
  const store=prepared.javaArgs.find(value=>value.startsWith('-Djavax.net.ssl.trustStore=')).split('=').slice(1).join('=');
  const integrity=prepared.javaArgs.find(value=>value.startsWith('-Djavax.net.ssl.trustStorePassword=')).split('=')[1];
  assert.ok(existsSync(store));assert.ok(prepared.javaArgs.includes('-Djavax.net.ssl.trustStoreType=PKCS12'));
  assert.ok(prepared.javaArgs.every(value=>!value.includes('invalidHostNameAllowed')&&!value.includes('trustAll')));
  const contents=await execute(tool,['-list','-v','-keystore',store,'-storetype','PKCS12','-storepass',integrity],options);
  assert.match(contents.stdout,/trustedCertEntry/);assert.doesNotMatch(contents.stdout,/PrivateKeyEntry/);
  await prepared.cleanup();assert.equal(existsSync(store),false);prepared=undefined;
 }finally{if(prepared)await prepared.cleanup();await rm(directory,{recursive:true,force:true});}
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

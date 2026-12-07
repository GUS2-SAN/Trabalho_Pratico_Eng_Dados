import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from '../apps/api-relational/src/app.ts';
import { normalizeCpf } from '@ufs/shared';

async function withOfficialApi(run) {
 const db=new PGlite();
 for(const file of ['bootstrap.sql','universidade.sql','post-restore.sql']) await db.exec(await readFile('database/relational/'+file,'utf8'));
 const server=createApp({query:async(sql,values)=>{const result=await db.query(sql,values);return {...result,rowCount:result.affectedRows??result.rows.length};}}).listen(0,'127.0.0.1');
 await once(server,'listening');
 const base=`http://127.0.0.1:${server.address().port}/api/relacional`;
 const request=async(method,path,body)=>{const response=await fetch(base+path,{method,headers:{'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:response.status,data:response.status===204?null:await response.json()};};
 try { await run({db,request}); }
 finally { server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await db.close(); }
}

test('API HTTP relacional com PostgreSQL embarcado: 4 CRUDs e restrições reais',async()=>{
 const db=new PGlite();
 await db.exec(await readFile('database/relational/bootstrap.sql','utf8'));
 await db.exec(await readFile('database/relational/universidade.sql','utf8'));
 await db.exec(await readFile('database/relational/post-restore.sql','utf8'));
 const server=createApp({query:async(sql,values)=>{const r=await db.query(sql,values);return {...r,rowCount:r.affectedRows??r.rows.length};}}).listen(0,'127.0.0.1');
 await once(server,'listening');const base=`http://127.0.0.1:${server.address().port}`;
 const request=async(method,path,body)=>{const r=await fetch(`${base}/api/relacional${path}`,{method,headers:{'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,data:r.status===204?null:await r.json()};};
 try{
  assert.equal((await fetch(base+'/health')).status,200);
  // Compare the common normalizer and HTTP writes with the actual official domain.
  for(const input of ['+1','00000000000001','1.5','-1.5','1.49','-1.49','5e-1','-5e-1','1e3','.49','9999999999999.49','1e-1000000']) {
   const canonical=(await db.query('SELECT $1::universidade.tipo_cpf::text cpf',[input])).rows[0].cpf;
   assert.equal(normalizeCpf(input),canonical,`Normalização SQL de ${input}`);
   const created=await request('POST','/usuarios',{cpf:input,nome:'Normalização NUMERIC'});
   assert.equal(created.status,201,JSON.stringify(created));assert.equal(created.data.cpf,canonical);
   assert.equal((await request('GET','/usuarios/'+canonical)).status,200);
   assert.equal((await request('DELETE','/usuarios/'+canonical)).status,204);
  }
  for(const input of ['9999999999999.5','-9999999999999.5','1e13','0e1073741824']) {
   await assert.rejects(db.query('SELECT $1::universidade.tipo_cpf',[input]),error=>error.code==='22003');
   assert.equal((await request('POST','/usuarios',{cpf:input,nome:'Fora da precisão'})).status,422);
  }
  for(const input of [true,[1],{},'NaN','Infinity']) assert.equal((await request('POST','/usuarios',{cpf:input,nome:'Tipo inválido'})).status,422);
  const nul=await request('POST','/usuarios',{cpf:'9900000000090',nome:'Nome\u0000inválido'});
  assert.equal(nul.status,422);assert.equal(nul.data.error.code,'INVALID_VALUE');

  const cpf='9900000000001';const user={cpf,nome:'Demonstração',email:['demo@example.org','',null,'texto,com,vírgulas'],telefone:[],login:'teste-isolado',senha:'teste-somente-escrita'};
  const userCreated=await request('POST','/usuarios',user);
  assert.equal(userCreated.status,201);assert.equal(Object.hasOwn(userCreated.data,'senha'),false);
  assert.equal((await request('POST','/usuarios',user)).status,409);
  assert.equal((await request('POST','/usuarios',{...user,cpf:'9900000000003'})).status,409,'login é UNIQUE');
  assert.equal((await request('POST','/usuarios',{cpf:'2'})).status,422);
  const userRead=await request('GET','/usuarios/'+cpf);
  assert.equal(userRead.data.nome,user.nome);assert.deepEqual(userRead.data.email,user.email);assert.deepEqual(userRead.data.telefone,[]);
  const {senha:_writeOnly,...userWithoutPassword}=user;
  assert.equal((await request('PUT','/usuarios/'+cpf,{...userWithoutPassword,nome:'Atualizado'})).status,200);
  assert.equal((await db.query('SELECT senha FROM universidade.usuario WHERE cpf=$1',[cpf])).rows[0].senha,user.senha);
  assert.ok((await request('GET','/usuarios')).data.every(row=>!Object.hasOwn(row,'senha')));
  const prof={mat_professor:'ZTST1',cpf,departamento:'DCOMP',formacao:'Doutorado',tipo_jornada_trabalho:'DE'};
  assert.equal((await request('POST','/professores',prof)).status,201);
  assert.equal((await request('POST','/professores',prof)).status,409,'matrícula é PK');
  assert.equal((await request('POST','/professores',{...prof,mat_professor:'ZTST4'})).status,409,'CPF do professor é UNIQUE');
  assert.equal((await request('POST','/professores',{mat_professor:'ZTST2',cpf:'9999999999999'})).status,422);
  assert.equal((await request('POST','/professores',{mat_professor:'ZTST2',departamento:'ZZZZZ'})).data.error.code,'FOREIGN_KEY_VIOLATION');
  assert.equal((await request('POST','/professores',{mat_professor:'ZTST3',formacao:'Inválido'})).status,422);
  assert.equal((await request('POST','/professores',{mat_professor:'ZTST3',tipo_jornada_trabalho:'30h'})).status,422);
  assert.equal((await request('POST','/professores',{mat_professor:'12345678'})).status,422);
  for(const matricula of ['ZNULO1','ZNULO2']) {
   const optional=await request('POST','/professores',{mat_professor:matricula,cpf:null,departamento:null,formacao:null,tipo_jornada_trabalho:null,salario:-1});
   assert.equal(optional.status,201);assert.equal(optional.data.cpf,null);
  }
  const sem=(await request('GET','/semestres')).data[0];const disc=(await request('GET','/disciplinas')).data[0];
  const turma={cod_disc:disc.cod_disc,numero:9876,ano:sem.ano,semestre:sem.semestre};
  const created=await request('POST','/turmas',turma);assert.equal(created.status,201,JSON.stringify(created));
  const id=created.data.id_turma;assert.ok(id>27,'sequência ajustada após dump');
  assert.equal((await request('POST','/turmas',turma)).status,409);
  assert.equal((await request('POST','/turmas',{...turma,cod_disc:'ZNAOEXIS'})).data.error.code,'FOREIGN_KEY_VIOLATION');
  assert.equal((await request('POST','/turmas',{...turma,numero:8888,ano:30000})).status,422);
  assert.equal((await request('POST','/turmas',{cod_disc:disc.cod_disc,ano:null,semestre:32767})).status,201,'FK composta usa MATCH SIMPLE');
  for(let n=0;n<2;n++) assert.equal((await request('POST','/turmas',{cod_disc:disc.cod_disc,numero:null,ano:null,semestre:null})).status,201,'UNIQUE permite múltiplos NULL');
  const association={id_turma:id,mat_professor:'ZTST1'};
  assert.equal((await request('POST','/leciona',{...association,id_turma:2147483647})).data.error.code,'FOREIGN_KEY_VIOLATION');
  assert.equal((await request('POST','/leciona',{...association,mat_professor:'ZNAOEXI'})).data.error.code,'FOREIGN_KEY_VIOLATION');
  assert.equal((await request('POST','/leciona',association)).status,201);
  assert.equal((await request('POST','/leciona',association)).status,409);
  assert.equal((await request('GET',`/leciona/${id}/ZTST1`)).status,200);
  assert.equal((await request('POST','/professores',{mat_professor:'ZTST3'})).status,201);
  const changed={id_turma:id,mat_professor:'ZTST3'};
  assert.equal((await request('PUT',`/leciona/${id}/ZTST1`,changed)).status,200);
  assert.equal((await request('GET',`/leciona/${id}/ZTST1`)).status,404);
  assert.equal((await db.query('SELECT mat_professor FROM universidade.leciona WHERE id_turma=$1',[id])).rows[0].mat_professor,'ZTST3');
  assert.equal((await request('POST','/leciona',association)).status,201);
  assert.equal((await request('PUT',`/leciona/${id}/ZTST1`,changed)).status,409);
  const otherClass=await request('POST','/turmas',{...turma,numero:9878});
  assert.equal(otherClass.status,201);
  const moved={id_turma:otherClass.data.id_turma,mat_professor:'ZTST3'};
  assert.equal((await request('PUT',`/leciona/${id}/ZTST3`,moved)).status,200);
  assert.equal((await request('GET',`/leciona/${id}/ZTST3`)).status,404);
  assert.equal((await request('GET',`/leciona/${moved.id_turma}/ZTST3`)).status,200);
  assert.equal((await request('GET',`/leciona/${id}/ZTST1`)).status,200,'alteração da outra associação não interfere nesta');
  assert.equal((await request('DELETE',`/leciona/${moved.id_turma}/ZTST3`)).status,204);
  assert.equal((await request('DELETE',`/turmas/${moved.id_turma}`)).status,204);
  for(const [path,body] of [
   ['/usuarios/9999999999998',{nome:'Inexistente'}],
   ['/professores/ZNAOEXI',{mat_professor:'ZNAOEXI'}],
   ['/turmas/2147483647',turma],
   ['/leciona/2147483647/ZNAOEXI',association],
   [`/leciona/${id}/ZNAOEXI`,association]
  ]) for(const method of ['GET','PUT','DELETE']) assert.equal((await request(method,path,method==='PUT'?body:undefined)).status,404,`${method} ${path}`);
  for(const entity of ['usuarios','professores','turmas','leciona']) assert.ok(Array.isArray((await request('GET','/'+entity)).data));
  assert.equal((await request('PUT','/professores/ZTST1',{...prof,mat_professor:'ZTST2'})).status,200);
  assert.equal((await request('GET',`/leciona/${id}/ZTST1`)).status,404);
  assert.equal((await request('GET',`/leciona/${id}/ZTST2`)).status,200);
  assert.equal((await request('PUT','/usuarios/'+cpf,{...user,cpf:'9900000000002'})).status,200);
  assert.equal((await request('GET','/professores/ZTST2')).data.cpf,'9900000000002');
  assert.equal((await request('PUT',`/turmas/${id}`,{...turma,numero:9877})).status,200);
  assert.equal((await request('DELETE','/usuarios/9900000000002')).status,204);
  assert.equal((await request('GET','/professores/ZTST2')).data.cpf,null);
  assert.equal((await request('DELETE',`/leciona/${id}/ZTST2`)).status,204);
  assert.equal((await request('POST','/leciona',{id_turma:id,mat_professor:'ZTST2'})).status,201);
  assert.equal((await request('DELETE',`/turmas/${id}`)).status,204);
  assert.equal((await request('GET',`/leciona/${id}/ZTST2`)).status,404);
  assert.equal((await request('DELETE','/professores/ZTST2')).status,204);
 }finally{await new Promise(r=>server.close(r));await db.close();}
});

test('PKs VARCHAR válidas vazias ou segmentos de URL reservados têm CRUD por query',async()=>{
 await withOfficialApi(async({request})=>{
  const turma=await request('POST','/turmas',{cod_disc:'COMP0212'});
  assert.equal(turma.status,201);
  for(const key of ['', '.', '..']) {
   const professor='/professores?'+new URLSearchParams({mat_professor:key});
   const association='/leciona?'+new URLSearchParams({id_turma:String(turma.data.id_turma),mat_professor:key});
   assert.equal((await request('POST','/professores',{mat_professor:key})).status,201);
   const found=await request('GET',professor);
   assert.equal(found.status,200);assert.equal(found.data.mat_professor,key);
   assert.equal((await request('POST','/leciona',{id_turma:turma.data.id_turma,mat_professor:key})).status,201);
   assert.equal((await request('GET',association)).data.mat_professor,key);
   assert.equal((await request('PUT',professor,{salario:100})).status,200);
   assert.equal((await request('GET',professor)).data.salario,100);
   assert.equal((await request('PUT',association,{})).status,200,'ambas as chaves omitidas são preservadas');
   assert.equal((await request('DELETE',association)).status,204);
   assert.equal((await request('GET',association)).status,404);
   assert.equal((await request('DELETE',professor)).status,204);
   assert.equal((await request('GET',professor)).status,404);
  }
  for(const entity of ['usuarios','professores','turmas','leciona']) assert.ok(Array.isArray((await request('GET','/'+entity)).data));
  for(const method of ['GET','PUT','DELETE']) {
   assert.equal((await request(method,'/leciona?id_turma='+turma.data.id_turma,method==='PUT'?{}:undefined)).status,422);
   assert.equal((await request(method,'/leciona?mat_professor=',method==='PUT'?{}:undefined)).status,422);
   assert.equal((await request(method,'/professores?mat_professor=&mat_professor=X',method==='PUT'?{}:undefined)).status,422);
  }
 });
});

test('geração de turma ignora PKs ocupadas por CRUD sem mascarar UNIQUE ou sobrescrever IDs',async()=>{
 await withOfficialApi(async({request})=>{
  const row={cod_disc:'COMP0212',ano:2017,semestre:2};
  assert.equal((await request('POST','/turmas',{...row,id_turma:28,numero:9001})).status,201);
  assert.equal((await request('POST','/turmas',{...row,id_turma:29,numero:9002})).status,201);
  const generated=await request('POST','/turmas',{...row,numero:9003});
  assert.equal(generated.status,201);assert.equal(generated.data.id_turma,30);
  assert.equal((await request('POST','/leciona',{id_turma:29,mat_professor:'P100'})).status,201);
  assert.equal((await request('PUT','/turmas/29',{...row,id_turma:31,numero:9002})).status,200);
  assert.equal((await request('GET','/leciona/29/P100')).status,404);
  assert.equal((await request('GET','/leciona/31/P100')).status,200,'PK alterada propaga ON UPDATE CASCADE');
  const next=await request('POST','/turmas',{...row,numero:9004});
  assert.equal(next.status,201);assert.equal(next.data.id_turma,32);
  const explicitConflict=await request('POST','/turmas',{...row,id_turma:28,numero:9005});
  assert.equal(explicitConflict.status,409,'ID explícito ocupado não é substituído');
  const businessConflict=await request('POST','/turmas',{...row,numero:9001});
  assert.equal(businessConflict.status,409);assert.match(businessConflict.data.error.message,/disciplina/);
  const concurrent=await Promise.all([9006,9007].map(numero=>request('POST','/turmas',{...row,numero})));
  assert.deepEqual(concurrent.map(result=>result.status),[201,201]);
  assert.equal(new Set(concurrent.map(result=>result.data.id_turma)).size,2);
  assert.equal((await request('GET','/turmas/28')).data.numero,9001,'colisão não sobrescreve linha antiga');
 });
});

test('salário textual conserva sintaxe e faixa FLOAT do PostgreSQL sem underflow silencioso',async()=>{
 await withOfficialApi(async({db,request})=>{
  for(const [index,input] of ['1e-1000','-1e-1000','0b10','0o10'].entries()) {
   await assert.rejects(db.query('SELECT $1::double precision',[input]),error=>['22003','22P02'].includes(error.code));
   const response=await request('POST','/professores',{mat_professor:'ZERR'+index,salario:input});
   assert.equal(response.status,422);assert.equal(response.data.error.code,'INVALID_VALUE');
  }
  for(const [index,input] of [-1,0,'2000.25','0x10','1e-300'].entries()) {
   const expected=(await db.query('SELECT $1::double precision salario',[input])).rows[0].salario;
   const response=await request('POST','/professores',{mat_professor:'ZNUM'+index,salario:input});
   assert.equal(response.status,201);assert.equal(response.data.salario,expected);
  }
  assert.equal((await request('POST','/professores',{mat_professor:'ZNONE',salario:null})).data.salario,null);
 });
});

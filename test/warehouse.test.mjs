import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('dump oficial, DW vazio, deduplicação, precedência, notas NULL e recarga',async()=>{
 const db=new PGlite();
 try {
  await db.exec('CREATE SCHEMA universidade');
  await db.exec(await readFile('database/relational/universidade.sql','utf8'));
  await db.exec(await readFile('warehouse/schema.sql','utf8'));
  await db.exec(await readFile('warehouse/staging.sql','utf8'));
  await db.exec(await readFile('warehouse/staging.sql','utf8')); // bootstrap repetível no DW existente
  for(const entity of ['usuario','professor','departamento','disciplina','semestre','turma','leciona','cursa']) {
   const {rows}=await db.query(`SELECT * FROM universidade.${entity}`);
   for(const row of rows) await db.query('INSERT INTO dw.staging_raw(fonte,entidade,payload) VALUES($1,$2,$3)',['RELACIONAL',entity,JSON.stringify(row)]);
  }
  const stage=(entity,row,source='MONGODB')=>db.query('INSERT INTO dw.staging_raw(fonte,entidade,payload) VALUES($1,$2,$3)',[source,entity,JSON.stringify(row)]);
  await stage('professor',{mat_professor:'P100',nome:'nome obsoleto'});
  await stage('turma',{id_turma:999,cod_disc:'COMP0460',numero:90,ano:2026,semestre:1,professores:['P100','M999'],matriculas:[{mat_estudante:'A',nota:5},{mat_estudante:'B',nota:4.9},{mat_estudante:'C',nota:null}]});
  await stage('professor',{mat_professor:'M999',nome:'Exclusivo MongoDB'});
  const load=async()=>{for(const name of ['dim_departamento','dim_professor','dim_disciplina','dim_semestre','fato_turma'])await db.exec(await readFile(`warehouse/load-${name}.sql`,'utf8'));};
  await load();
  const metrics=(await db.query("SELECT * FROM dw.fato_turma WHERE chave_turma='OP:999'")).rows;
  assert.equal(metrics.length,2,'uma linha por turma/professor');
  assert.equal(metrics[0].numero_discentes_matriculados,3);assert.equal(metrics[0].numero_aprovados,1);assert.equal(metrics[0].numero_reprovados,1);
  assert.equal(Number(metrics[0].media_notas),4.95);
  assert.notEqual((await db.query("SELECT nome FROM dw.dim_professor WHERE chave_natural='OP:P100'")).rows[0].nome,'nome obsoleto');
  const before=(await db.query('SELECT count(*) n FROM dw.fato_turma')).rows[0].n;
  await load();assert.equal((await db.query('SELECT count(*) n FROM dw.fato_turma')).rows[0].n,before);
  const invalid=(await db.query('SELECT * FROM dw.fato_turma WHERE numero_aprovados+numero_reprovados>numero_discentes_matriculados')).rows;
  assert.equal(invalid.length,0);
  await db.exec("DELETE FROM dw.staging_raw WHERE fonte='MONGODB' AND entidade='turma'");await load();
  assert.equal((await db.query("SELECT count(*) n FROM dw.fato_turma WHERE chave_turma='OP:999'")).rows[0].n,0);
 } finally {await db.close();}
});

test('CSV: graduação, filtro 2020–2026, SIAPE mascarado, notas indisponíveis',async()=>{
 const db=new PGlite();try{
  await db.exec(await readFile('warehouse/schema.sql','utf8'));await db.exec(await readFile('warehouse/staging.sql','utf8'));
  const stage=(e,r)=>db.query("INSERT INTO dw.staging_raw(fonte,entidade,payload) VALUES('CSV_UFS',$1,$2)",[e,JSON.stringify(r)]);
  await stage('departamento',{sigla:' DCOMP ',nome:'Computação'});
  await stage('disciplina',{codigo:'COMP1',nome:'Engenharia',departamento:'DCOMP',cr_total:'4',nivel:'G'});
  await stage('disciplina',{codigo:'POS1',nome:'Pós',departamento:'DCOMP',cr_total:'4',nivel:'S'});
  for(const nome of ['Ana Silva','Maria Silva'])await stage('professor',{siape:'123****',nome,lotacao:'Computação'});
  for(const [ano,codigo] of [[2019,'COMP1'],[2020,'COMP1'],[2026,'COMP1'],[2027,'COMP1'],[2026,'POS1']])await stage('turma',{ano,periodo:1,codigo_componente:codigo,codigo_turma:'TURMA 01',campus_turma:'SC',tipo:'REGULAR',docentes:'Ana Silva, Maria Silva',matriculados:'10'});
  for(const name of ['dim_departamento','dim_professor','dim_disciplina','dim_semestre','fato_turma'])await db.exec(await readFile(`warehouse/load-${name}.sql`,'utf8'));
  const rows=(await db.query('SELECT * FROM dw.fato_turma')).rows;assert.equal(rows.length,4);
  assert.ok(rows.every(r=>r.numero_discentes_matriculados===10&&r.media_notas===null&&r.numero_aprovados===null&&r.numero_reprovados===null));
  assert.equal((await db.query("SELECT count(*) n FROM dw.dim_professor WHERE fonte_origem='CSV_UFS'")).rows[0].n,2);
 }finally{await db.close();}
});

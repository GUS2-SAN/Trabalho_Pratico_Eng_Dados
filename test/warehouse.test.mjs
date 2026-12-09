import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('professores inferidos: cria ausentes e recarga isolada preserva dados e sequência',async()=>{
 const db=new PGlite();
 try{
  await db.exec(await readFile('warehouse/schema.sql','utf8'));
  await db.exec(await readFile('warehouse/staging.sql','utf8'));
  const stage=(entity,payload)=>db.query("INSERT INTO dw.staging_raw(fonte,entidade,payload) VALUES('CSV_UFS',$1,$2)",[entity,JSON.stringify(payload)]);
  await stage('disciplina',{codigo:'REGTEST',nome:'Disciplina de teste',nivel:'G',cr_total:'4'});
  for(const codigo_turma of ['T1','T2'])await stage('turma',{codigo_componente:'REGTEST',componente_curricular:'Disciplina de teste',codigo_turma,
   ano:2026,periodo:1,campus_turma:'SC',tipo:'REGULAR',docentes:'Docente sem cadastro, Docente conhecido',matriculados:'2'});
  const missing='CSV:SEM_CADASTRO:DOCENTE SEM CADASTRO';
  const existing='CSV:SEM_CADASTRO:DOCENTE CONHECIDO';
  await db.query("INSERT INTO dw.dim_professor(chave_natural,mat_professor_origem,nome,fonte_origem,id_origem) VALUES($1,$1,'Nome preservado','INFERIDO',$1)",[existing]);
  assert.equal((await db.query('SELECT count(*)::int n FROM dw.dim_professor WHERE chave_natural=$1',[missing])).rows[0].n,0);
  const sql=await readFile('warehouse/load-dim_professor.sql','utf8');
  const marker='INSERT INTO dw.dim_professor(chave_natural,mat_professor_origem,nome,fonte_origem,id_origem)';
  const position=sql.indexOf(marker);assert.ok(position>0,'exercita somente o segundo INSERT, sem executar o UPSERT de professores');
  const inferred=sql.slice(position);
  await db.exec(inferred);
  const created=(await db.query('SELECT nome,fonte_origem FROM dw.dim_professor WHERE chave_natural=$1',[missing])).rows;
  assert.deepEqual(created,[{nome:'DOCENTE SEM CADASTRO',fonte_origem:'INFERIDO'}]);
  const snapshot=async()=>(await db.query('SELECT * FROM dw.dim_professor ORDER BY chave_natural')).rows;
  const sequence=async()=>(await db.query("SELECT pg_sequence_last_value(pg_get_serial_sequence('dw.dim_professor','sk_professor')::regclass)::text valor")).rows[0].valor;
  const before=await snapshot(),sequenceBefore=await sequence();
  assert.equal(before.length,3,'dois candidatos de turmas distintas são deduplicados; inclui DESCONHECIDO');
  assert.equal(before.find(row=>row.chave_natural===existing).nome,'Nome preservado');
  await db.exec(inferred);
  assert.deepEqual(await snapshot(),before,'a recarga isolada não muda atributos ou chaves substitutas');
  assert.equal(await sequence(),sequenceBefore,'chaves já existentes não devem consumir novas identidades');
 }finally{await db.close();}
});

test('notas BSON Extended JSON e expoentes preservam métricas disponíveis',async()=>{
 const db=new PGlite();
 try {
  await db.exec(await readFile('warehouse/schema.sql','utf8'));
  await db.exec(await readFile('warehouse/staging.sql','utf8'));
  const stage=(entity,payload)=>db.query("INSERT INTO dw.staging_raw(fonte,entidade,payload) VALUES('MONGODB',$1,$2)",[entity,JSON.stringify(payload)]);
  await stage('disciplina',{cod_disc:'NUMTEST',nome:'Notas BSON',creditos:4});
  await stage('professor',{mat_professor:'BSON001',nome:'Docente BSON'});
  await stage('turma',{id_turma:990001,cod_disc:'NUMTEST',ano:2026,semestre:1,professores:['BSON001'],matriculas:[
   {mat_estudante:'E1',nota:{$numberDecimal:'7.5'}},
   {mat_estudante:'E2',nota:{$numberDouble:'4e0'}},
   {mat_estudante:'E3',nota:1e-7},
   {mat_estudante:'E4',nota:null}
  ]});
  for(const name of ['dim_departamento','dim_professor','dim_disciplina','dim_semestre','fato_turma'])await db.exec(await readFile(`warehouse/load-${name}.sql`,'utf8'));
  const row=(await db.query("SELECT * FROM dw.fato_turma WHERE chave_turma='MONGODB:990001'")).rows[0];
  assert.equal(row.numero_discentes_matriculados,4);
  assert.ok(Math.abs(Number(row.media_notas)-(7.5+4+1e-7)/3)<1e-10);
  assert.equal(row.numero_aprovados,1);assert.equal(row.numero_reprovados,2);
  const parsed=(await db.query("SELECT dw.numero($1) decimal, dw.numero($2) inteiro, dw.numero($3) longo, dw.numero('1e-7') expoente, dw.numero('1,25') virgula, dw.numero('texto') ausente, dw.numero('{invalido') malformado",[JSON.stringify({$numberDecimal:'7.5'}),JSON.stringify({$numberInt:'5'}),JSON.stringify({$numberLong:'6'})])).rows[0];
  assert.equal(Number(parsed.decimal),7.5);assert.equal(Number(parsed.inteiro),5);assert.equal(Number(parsed.longo),6);assert.equal(Number(parsed.expoente),1e-7);assert.equal(Number(parsed.virgula),1.25);assert.equal(parsed.ausente,null);assert.equal(parsed.malformado,null);
 } finally {await db.close();}
});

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
  const metrics=(await db.query("SELECT * FROM dw.fato_turma WHERE chave_turma='MONGODB:999'")).rows;
  assert.equal(metrics.length,2,'uma linha por turma/professor');
  assert.equal(metrics[0].numero_discentes_matriculados,3);assert.equal(metrics[0].numero_aprovados,1);assert.equal(metrics[0].numero_reprovados,1);
  assert.equal(Number(metrics[0].media_notas),4.95);
  assert.notEqual((await db.query("SELECT nome FROM dw.dim_professor WHERE chave_natural='OP:P100'")).rows[0].nome,'nome obsoleto');
  const before=(await db.query('SELECT count(*) n FROM dw.fato_turma')).rows[0].n;
  await load();assert.equal((await db.query('SELECT count(*) n FROM dw.fato_turma')).rows[0].n,before);
  const invalid=(await db.query('SELECT * FROM dw.fato_turma WHERE numero_aprovados+numero_reprovados>numero_discentes_matriculados')).rows;
  assert.equal(invalid.length,0);
  await db.exec("DELETE FROM dw.staging_raw WHERE fonte='MONGODB' AND entidade='turma'");await load();
  assert.equal((await db.query("SELECT count(*) n FROM dw.fato_turma WHERE chave_turma='MONGODB:999'")).rows[0].n,0);
 } finally {await db.close();}
});

test('CSV: graduação, filtro 2020–2026, SIAPE mascarado, notas indisponíveis',async()=>{
 const db=new PGlite();try{
  await db.exec(await readFile('warehouse/schema.sql','utf8'));await db.exec(await readFile('warehouse/staging.sql','utf8'));
  const stage=(e,r)=>db.query("INSERT INTO dw.staging_raw(fonte,entidade,payload) VALUES('CSV_UFS',$1,$2)",[e,JSON.stringify(r)]);
  await stage('departamento',{sigla:' DCOMP ',nome:'Computação'});
  await stage('disciplina',{id_componente:'99',codigo:'COMP1',nome:'Engenharia',departamento:'DCOMP',cr_total:'4',nivel:'G'});
  await stage('disciplina',{id_componente:'1',codigo:'COMP1',nome:'Especialização',departamento:'DCOMP',cr_total:'8',nivel:'L'});
  await stage('disciplina',{codigo:'POS1',nome:'Pós',departamento:'DCOMP',cr_total:'4',nivel:'S'});
  for(const nome of ['Ana Silva','Maria Silva'])await stage('professor',{siape:'123****',nome,lotacao:'Computação'});
  for(const [ano,codigo] of [[2019,'COMP1'],[2020,'COMP1'],[2026,'COMP1'],[2027,'COMP1'],[2026,'POS1']])await stage('turma',{ano,periodo:1,codigo_componente:codigo,componente_curricular:codigo==='COMP1'?'Engenharia':'Pós',codigo_turma:'TURMA 01',campus_turma:'SC',tipo:'REGULAR',docentes:'Ana Silva, Maria Silva',matriculados:'10'});
  const segundaPublicacao={ano:2026,periodo:1,codigo_componente:'COMP1',componente_curricular:'Engenharia',codigo_turma:'TURMA 01',campus_turma:'SC',tipo:'REGULAR',docentes:'Ana Silva',matriculados:'7',descricao_horario:'4T3456'};
  await stage('turma',segundaPublicacao);await stage('turma',segundaPublicacao); // cópia exata não duplica; oferta distinta sobrevive
  await stage('turma',{...segundaPublicacao,componente_curricular:'Especialização',matriculados:'99'}); // código reutilizado fora da graduação
  for(const name of ['dim_departamento','dim_professor','dim_disciplina','dim_semestre','fato_turma'])await db.exec(await readFile(`warehouse/load-${name}.sql`,'utf8'));
  const rows=(await db.query('SELECT * FROM dw.fato_turma')).rows;assert.equal(rows.length,5);
  assert.deepEqual(rows.map(r=>r.numero_discentes_matriculados).sort((a,b)=>a-b),[7,10,10,10,10]);
  assert.equal(new Set(rows.map(r=>r.chave_turma)).size,3);
  assert.ok(rows.every(r=>r.media_notas===null&&r.numero_aprovados===null&&r.numero_reprovados===null));
  assert.equal((await db.query("SELECT nome FROM dw.dim_disciplina WHERE cod_disc='COMP1'")).rows[0].nome,'Engenharia');
  assert.equal((await db.query("SELECT count(*) n FROM dw.dim_professor WHERE fonte_origem='CSV_UFS'")).rows[0].n,2);
 }finally{await db.close();}
});

test('métricas distinguem ausência de notas, resultados calculados e total desconhecido',async t=>{
 const db=new PGlite();
 const scenarios=[
  {name:'A nenhuma nota',notes:[null,null,null],expected:[3,null,null,null]},
  {name:'B notas parciais',notes:[8,4,null],expected:[3,6,1,1]},
  {name:'C todos aprovados',notes:[5,7,9],expected:[3,7,3,0]},
  {name:'D todos reprovados',notes:[1,3,4],expected:[3,8/3,0,3]},
  {name:'E nota cinco aprova',notes:[5],expected:[1,5,1,0]},
  {name:'F sem matrículas',notes:[],expected:[0,null,null,null]},
 ];
 try{
  await db.exec(await readFile('warehouse/schema.sql','utf8'));
  await db.exec(await readFile('warehouse/staging.sql','utf8'));
  const stage=(source,entity,doc)=>db.query('INSERT INTO dw.staging_raw(fonte,entidade,payload) VALUES($1,$2,$3)',[source,entity,JSON.stringify(doc)]);
  for(const source of ['RELACIONAL','MONGODB']){
   await stage(source,'departamento',{cod_depto:'DTEST',nome:'Departamento de teste'});
   await stage(source,'disciplina',{cod_disc:'TST0001',nome:'Disciplina de teste',creditos:4,depto_responsavel:'DTEST'});
   await stage(source,'professor',{mat_professor:'P100',nome:'Professor de teste',departamento:'DTEST'});
   for(const [index,scenario] of scenarios.entries()){
    const id=700+index+(source==='MONGODB'?100:0);
    const turma={id_turma:id,cod_disc:'TST0001',numero:index,ano:2026,semestre:1};
    if(source==='MONGODB')Object.assign(turma,{professores:['P100'],matriculas:scenario.notes.map((nota,n)=>({mat_estudante:`T${n}`,nota}))});
    await stage(source,'turma',turma);
    if(source==='RELACIONAL'){
     await stage(source,'leciona',{id_turma:id,mat_professor:'P100'});
     for(const [n,nota] of scenario.notes.entries())await stage(source,'cursa',{id_turma:id,mat_estudante:`T${n}`,nota});
    }
   }
  }
  await stage('CSV_UFS','disciplina',{codigo:'CSVTEST',nome:'Componente teste',departamento:'DTEST',nivel:'G',cr_total:'4'});
  for(const total of ['10','0',''])await stage('CSV_UFS','turma',{codigo_componente:'CSVTEST',codigo_turma:`TOTAL_${total}`,ano:'2026',periodo:'1',matriculados:total,docentes:''});
  await stage('MONGODB','turma',{id_turma:899,cod_disc:'TST0001',ano:2026,semestre:1,professores:['P100']}); // extração incompleta não comprova zero
  for(const name of ['dim_departamento','dim_professor','dim_disciplina','dim_semestre','fato_turma'])await db.exec(await readFile(`warehouse/load-${name}.sql`,'utf8'));
  for(const source of ['RELACIONAL','MONGODB'])for(const[index,scenario]of scenarios.entries())await t.test(`${source}: ${scenario.name}`,async()=>{
   const id=String(700+index+(source==='MONGODB'?100:0));
   const row=(await db.query('SELECT * FROM dw.fato_turma WHERE fonte_origem=$1 AND id_origem=$2',[source,id])).rows[0];
   assert.ok(row,'turma deve gerar fato');
   const actual=[row.numero_discentes_matriculados,row.media_notas===null?null:Number(row.media_notas),row.numero_aprovados,row.numero_reprovados];
   assert.deepEqual([actual[0],actual[2],actual[3]],[scenario.expected[0],scenario.expected[2],scenario.expected[3]]);
   if(scenario.expected[1]===null)assert.equal(actual[1],null);else assert.ok(Math.abs(actual[1]-scenario.expected[1])<1e-10);
  });
  await t.test('G CSV conserva total conhecido e não inventa notas',async()=>{
   const rows=(await db.query("SELECT * FROM dw.fato_turma WHERE fonte_origem='CSV_UFS' ORDER BY numero_discentes_matriculados NULLS LAST")).rows;
   assert.deepEqual(rows.map(r=>r.numero_discentes_matriculados),[0,10,null]);
   assert.ok(rows.every(r=>r.media_notas===null&&r.numero_aprovados===null&&r.numero_reprovados===null));
  });
  await t.test('Mongo sem array extraído mantém total desconhecido',async()=>{
   const row=(await db.query("SELECT * FROM dw.fato_turma WHERE fonte_origem='MONGODB' AND id_origem='899'")).rows[0];
   assert.equal(row.numero_discentes_matriculados,null);
   assert.equal(row.numero_aprovados,null);assert.equal(row.numero_reprovados,null);
  });
 }finally{await db.close();}
});

test('fontes: proveniência, colisões, alterações, exclusões e rastreabilidade',async t=>{
 const db=new PGlite();
 try{
  await db.exec('CREATE SCHEMA universidade');
  await db.exec(await readFile('database/relational/universidade.sql','utf8'));
  await db.exec(await readFile('warehouse/schema.sql','utf8'));
  await db.exec(await readFile('warehouse/staging.sql','utf8'));
  const stage=(source,entity,doc)=>db.query('INSERT INTO dw.staging_raw(fonte,entidade,payload) VALUES($1,$2,$3)',[source,entity,JSON.stringify(doc)]);
  const refreshPg=async()=>{
   await db.exec("DELETE FROM dw.staging_raw WHERE fonte='RELACIONAL'");
   for(const entity of ['usuario','professor','departamento','curso','estudante','vinculo','projeto','plano','disciplina','semestre','sala','horario','turma','leciona','alocacao','cursa']){
    const {rows}=await db.query(`SELECT * FROM universidade.${entity}`);
    for(const row of rows){delete row.senha;await stage('RELACIONAL',entity,row);}
   }
   await stage('RELACIONAL','_extracao',{completa:true});
  };
  const seed=JSON.parse(await readFile('database/nosql/seed-data.json','utf8'));
  const entities={usuarios:'usuario',professores:'professor',departamentos:'departamento',cursos:'curso',estudantes:'estudante',vinculos:'vinculo',projetos:'projeto',planos:'plano',disciplinas:'disciplina',semestres:'semestre',salas:'sala',horarios:'horario',turmas:'turma',alocacoes:'alocacao'};
  for(const[collection,entity]of Object.entries(entities))for(const doc of seed.collections[collection]){
   const clean={...doc};delete clean.senha;await stage('MONGODB',entity,clean);
  }
  const load=async()=>{for(const name of ['dim_departamento','dim_professor','dim_disciplina','dim_semestre','fato_turma'])await db.exec(await readFile(`warehouse/load-${name}.sql`,'utf8'));};
  const facts=async key=>(await db.query('SELECT * FROM dw.fato_turma WHERE chave_turma=$1',[key])).rows;
  await refreshPg();await load();
  await t.test('1 dump igual não duplica fatos nem produz conflitos',async()=>{
   const expected=(await db.query('SELECT count(*) n FROM universidade.turma LEFT JOIN universidade.leciona USING(id_turma)')).rows[0].n;
   assert.equal((await db.query('SELECT count(*) n FROM dw.fato_turma')).rows[0].n,expected);
   assert.equal((await db.query('SELECT count(*) n FROM dw.v_conflitos_fontes')).rows[0].n,0);
   for(const id of seed.collections.professores.map(p=>p.mat_professor))assert.equal((await db.query("SELECT dw.chave_operacional('professor',$1,'MONGODB') k",[id])).rows[0].k,'OP:'+id);
  });
  await t.test('2 turma exclusiva PostgreSQL é integrada',async()=>{
   await db.exec("INSERT INTO universidade.turma(id_turma,cod_disc,numero,ano,semestre) VALUES(900,'COMP0196',9900,2017,2); INSERT INTO universidade.leciona VALUES(900,'P100'); INSERT INTO universidade.cursa VALUES('E101',900,7)");
   await refreshPg();await load();
   assert.equal((await facts('RELACIONAL:900'))[0].numero_aprovados,1);
  });
  await t.test('3 turma exclusiva MongoDB é integrada',async()=>{
   await stage('MONGODB','turma',{id_turma:901,cod_disc:'COMP0196',numero:9901,ano:2017,semestre:2,professores:['P100'],matriculas:[{mat_estudante:'E101',nota:8},{mat_estudante:'E104',nota:null}]});
   await load();const row=(await facts('MONGODB:901'))[0];assert.equal(row.numero_discentes_matriculados,2);assert.equal(Number(row.media_notas),8);
  });
  await t.test('4 vários professores repetem métricas somente no grão',async()=>{
   await stage('MONGODB','turma',{id_turma:902,cod_disc:'COMP0196',ano:2017,semestre:2,professores:['P100','P200'],matriculas:[{mat_estudante:'E101',nota:8},{mat_estudante:'E104',nota:4},{mat_estudante:'E109',nota:null}]});
   await load();const rows=await facts('MONGODB:902');assert.equal(rows.length,2);assert.ok(rows.every(r=>r.numero_discentes_matriculados===3));
   const total=(await db.query("SELECT sum(n) n FROM (SELECT max(numero_discentes_matriculados) n FROM dw.fato_turma WHERE chave_turma='MONGODB:902' GROUP BY chave_turma) x")).rows[0].n;assert.equal(Number(total),3);
  });
  await t.test('5 matrículas compartilhadas não são somadas duas vezes',async()=>{
   const expected=(await db.query('SELECT count(*) n FROM universidade.cursa WHERE id_turma=1')).rows[0].n;
   assert.ok((await facts('OP:1')).every(r=>r.numero_discentes_matriculados===expected));
  });
  await t.test('6 alteração Mongo no dump é auditada sem sobrescrever PG',async()=>{
   await db.query("UPDATE dw.staging_raw SET payload=$1 WHERE fonte='MONGODB' AND entidade='turma' AND payload::jsonb->>'id_turma'='1'",[JSON.stringify({...seed.collections.turmas.find(x=>x.id_turma===1),professores:['P200'],matriculas:[{mat_estudante:'E101',nota:1}]})]);
   await load();assert.equal((await facts('OP:1'))[0].fonte_origem,'RELACIONAL');
   assert.equal((await db.query("SELECT tipo FROM dw.v_conflitos_fontes WHERE entidade='turma' AND id_origem='1'")).rows[0].tipo,'ATRIBUTOS_DIVERGENTES');
  });
  await t.test('7 alteração PostgreSQL atualiza atributo da dimensão',async()=>{
   await db.exec("UPDATE universidade.usuario SET nome='Professor alterado na fonte PG' WHERE cpf=(SELECT cpf FROM universidade.professor WHERE mat_professor='P100')");
   await refreshPg();await load();assert.equal((await db.query("SELECT nome FROM dw.dim_professor WHERE chave_natural='OP:P100'")).rows[0].nome,'Professor alterado na fonte PG');
  });
  await t.test('8 exclusão PG não é revertida pelo espelho Mongo antigo',async()=>{
   await db.exec('DELETE FROM universidade.turma WHERE id_turma=1');await refreshPg();await load();assert.equal((await facts('OP:1')).length,0);
   assert.equal((await db.query("SELECT tipo FROM dw.v_conflitos_fontes WHERE entidade='turma' AND id_origem='1'")).rows[0].tipo,'AUSENTE_NA_FONTE_AUTORITATIVA');
  });
  await t.test('9 colisão de IDs novos mantém duas identidades e notas',async()=>{
   await stage('MONGODB','turma',{id_turma:900,cod_disc:'COMP0197',ano:2017,semestre:2,professores:['P200'],matriculas:[{mat_estudante:'E101',nota:2}]});
   await load();assert.equal(Number((await facts('RELACIONAL:900'))[0].media_notas),7);assert.equal(Number((await facts('MONGODB:900'))[0].media_notas),2);
   assert.equal((await db.query("SELECT tipo FROM dw.v_conflitos_fontes WHERE entidade='turma' AND id_origem='900'")).rows[0].tipo,'COLISAO_INDEPENDENTE');
  });
  await t.test('10 curso e usuário sem turma ficam na linhagem sem fatos artificiais',async()=>{
   const before=(await db.query('SELECT count(*) n FROM dw.fato_turma')).rows[0].n;
   await stage('MONGODB','curso',{idcurso:900,nome:'Curso de teste',turno:'Noturno'});await stage('MONGODB','usuario',{cpf:'9900000000001',nome:'Usuário de teste'});
   await load();assert.equal((await db.query('SELECT count(*) n FROM dw.fato_turma')).rows[0].n,before);
   assert.equal((await db.query("SELECT count(*) n FROM dw.linhagem WHERE fonte_origem='MONGODB' AND entidade='curso' AND id_origem='900'")).rows[0].n,1);
  });
  await t.test('11 usuário Mongo altera professor exclusivo que o referencia',async()=>{
   await stage('MONGODB','professor',{mat_professor:'NOVO1',cpf:'9900000000001',departamento:'DCOMP',formacao:'Doutorado',tipo_jornada_trabalho:'DE'});
   await db.query("UPDATE dw.staging_raw SET payload=$1 WHERE fonte='MONGODB' AND entidade='usuario' AND payload::jsonb->>'cpf'='9900000000001'",[JSON.stringify({cpf:'9900000000001',nome:'Nome atualizado no Mongo'})]);
   await load();assert.equal((await db.query("SELECT nome FROM dw.dim_professor WHERE chave_natural='MONGODB:NOVO1'")).rows[0].nome,'Nome atualizado no Mongo');
  });
  await t.test('12 exclusão de estudante Mongo reflete remoção das inscrições exclusivas',async()=>{
   // Representa o documento após o CASCADE do serviço, exercitado também contra Mongo real.
   await db.query("UPDATE dw.staging_raw SET payload=$1 WHERE fonte='MONGODB' AND entidade='turma' AND payload::jsonb->>'id_turma'='902'",[JSON.stringify({id_turma:902,cod_disc:'COMP0196',ano:2017,semestre:2,professores:['P100','P200'],matriculas:[{mat_estudante:'E101',nota:8},{mat_estudante:'E109',nota:null}]})]);
   await load();assert.ok((await facts('MONGODB:902')).every(r=>r.numero_discentes_matriculados===2&&r.numero_aprovados===1&&r.numero_reprovados===0));
  });
  await t.test('matrículas de professor diferem por caixa como no VARCHAR oficial',async()=>{
   await stage('MONGODB','professor',{mat_professor:'novo1',nome:'Outra identidade'});await load();
   assert.equal((await db.query("SELECT count(*) n FROM dw.dim_professor WHERE chave_natural IN ('MONGODB:NOVO1','MONGODB:novo1')")).rows[0].n,2);
  });
  const before=(await db.query('SELECT count(*) n FROM dw.fato_turma')).rows[0].n;await load();
  assert.equal((await db.query('SELECT count(*) n FROM dw.fato_turma')).rows[0].n,before,'recarga não duplica novos IDs em namespaces distintos');
 }finally{await db.close();}
});

-- Preparação administrativa. O ETL apenas lê as views e manipula linhas.
CREATE OR REPLACE FUNCTION dw.texto(v text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT NULLIF(NULLIF(trim(v),''),'null')
$$;
CREATE OR REPLACE FUNCTION dw.codigo(v text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT upper(dw.texto(v))
$$;
CREATE OR REPLACE FUNCTION dw.numero(v text) RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
 SELECT CASE WHEN replace(trim(v),',','.') ~ '^-?[0-9]+([.][0-9]+)?$' THEN replace(trim(v),',','.')::numeric END
$$;
CREATE OR REPLACE VIEW dw.raw AS
 SELECT fonte,entidade,payload::jsonb j,
 CASE fonte WHEN 'CSV_UFS' THEN 1 WHEN 'RELACIONAL' THEN 2 ELSE 3 END prioridade
 FROM dw.staging_raw;
CREATE OR REPLACE VIEW dw.v_departamento AS
 SELECT DISTINCT ON (cod_depto) * FROM (
 SELECT dw.codigo(coalesce(j->>'cod_depto',j->>'sigla')) cod_depto,
 dw.texto(j->>'nome') nome,fonte,coalesce(j->>'cod_depto',j->>'id_unidade',j->>'sigla') id_origem,prioridade
 FROM dw.raw WHERE entidade='departamento') x
 WHERE cod_depto IS NOT NULL ORDER BY cod_depto,prioridade,nome;
CREATE OR REPLACE VIEW dw.v_departamento_alias AS
 SELECT alias,min(cod_depto) cod_depto FROM (
 SELECT dw.codigo(a.alias) alias,dw.codigo(coalesce(r.j->>'cod_depto',r.j->>'sigla')) cod_depto
 FROM dw.raw r,LATERAL unnest(ARRAY[r.j->>'cod_depto',r.j->>'sigla',r.j->>'sigla_academica']) a(alias)
 WHERE entidade='departamento') x WHERE alias IS NOT NULL
 GROUP BY alias HAVING count(DISTINCT cod_depto)=1;
CREATE OR REPLACE VIEW dw.v_professor AS
 WITH nomes_departamento AS MATERIALIZED (
 SELECT dw.codigo(nome) nome,CASE WHEN count(*)=1 THEN min(cod_depto) END cod_depto FROM dw.v_departamento GROUP BY dw.codigo(nome)
 ), usuarios AS MATERIALIZED (
 SELECT fonte,j->>'cpf' cpf,dw.texto(j->>'nome') nome FROM dw.raw WHERE entidade='usuario'
 ), p AS (
 SELECT r.*, CASE WHEN r.fonte='CSV_UFS' THEN 'CSV:'||dw.codigo(j->>'nome')||'|'||coalesce(dw.codigo(j->>'lotacao'),'')
 ELSE 'OP:'||dw.codigo(j->>'mat_professor') END chave_natural,
 coalesce(j->>'mat_professor',j->>'siape') mat_professor,
 coalesce(dw.texto(j->>'nome'),u.nome) nome,
 coalesce(dw.codigo(j->>'departamento'),d.cod_depto) departamento
 FROM dw.raw r LEFT JOIN usuarios u ON u.fonte=r.fonte AND u.cpf=r.j->>'cpf'
 LEFT JOIN nomes_departamento d ON d.nome=dw.codigo(r.j->>'lotacao') WHERE entidade='professor')
 SELECT DISTINCT ON (chave_natural) chave_natural,mat_professor,nome,
 CASE dw.codigo(j->>'tipo_jornada_trabalho') WHEN 'DEDICAÇÃO EXCLUSIVA' THEN 'DE' WHEN '20 HORAS' THEN '20h' WHEN '40 HORAS' THEN '40h' ELSE dw.texto(j->>'tipo_jornada_trabalho') END jornada,
 dw.texto(j->>'formacao') formacao,departamento,fonte,mat_professor id_origem,prioridade
 FROM p WHERE chave_natural IS NOT NULL ORDER BY chave_natural,prioridade,nome;
CREATE OR REPLACE VIEW dw.v_disciplina AS
 WITH aliases AS MATERIALIZED (SELECT * FROM dw.v_departamento_alias)
 SELECT DISTINCT ON (cod_disc) * FROM (
 SELECT dw.codigo(coalesce(j->>'cod_disc',j->>'codigo')) cod_disc,
 dw.texto(j->>'nome') nome,
 coalesce(a.cod_depto,dw.codigo(coalesce(j->>'depto_responsavel',j->>'departamento'))) departamento,
 dw.numero(coalesce(j->>'creditos',j->>'cr_total')) creditos,
 dw.codigo(j->>'nivel') nivel,fonte,coalesce(j->>'cod_disc',j->>'id_componente',j->>'codigo') id_origem,prioridade
 FROM dw.raw r LEFT JOIN aliases a ON a.alias=dw.codigo(coalesce(r.j->>'depto_responsavel',r.j->>'departamento')) WHERE entidade='disciplina') x
 WHERE cod_disc IS NOT NULL ORDER BY cod_disc,prioridade,id_origem;
CREATE OR REPLACE VIEW dw.v_turma AS
 WITH t AS (
 SELECT r.*,dw.codigo(coalesce(j->>'cod_disc',j->>'codigo_componente')) cod_disc,
 dw.numero(j->>'ano')::integer ano,dw.numero(coalesce(j->>'semestre',j->>'periodo'))::integer periodo,
 CASE WHEN fonte='CSV_UFS' THEN 'CSV:'||concat_ws('|',dw.codigo(j->>'codigo_componente'),dw.codigo(j->>'codigo_turma'),j->>'ano',j->>'periodo',dw.codigo(j->>'campus_turma'),dw.codigo(j->>'tipo'))
 ELSE 'OP:'||(j->>'id_turma') END chave_turma,
 coalesce(j->>'id_turma',concat_ws('|',j->>'codigo_componente',j->>'codigo_turma',j->>'ano',j->>'periodo',j->>'campus_turma',j->>'tipo')) id_origem
 FROM dw.raw r WHERE entidade='turma')
 SELECT DISTINCT ON (chave_turma) t.* FROM t LEFT JOIN dw.v_disciplina d USING(cod_disc)
 WHERE (t.fonte<>'CSV_UFS' OR (t.ano BETWEEN 2020 AND 2026 AND d.nivel='G'))
 AND (t.fonte='CSV_UFS' OR d.nivel IS NULL OR d.nivel='G')
 ORDER BY chave_turma,t.prioridade,t.j::text;
CREATE OR REPLACE VIEW dw.v_semestre AS
 SELECT DISTINCT ON (ano,periodo) ano,periodo,fonte,id_origem FROM (
 SELECT dw.numero(j->>'ano')::integer ano,dw.numero(j->>'semestre')::integer periodo,fonte,
 concat_ws('|',j->>'ano',j->>'semestre') id_origem,prioridade FROM dw.raw WHERE entidade='semestre'
 UNION ALL SELECT coalesce(ano,0),coalesce(periodo,0),fonte,concat_ws('|',ano,periodo),prioridade FROM dw.v_turma
 ) x WHERE ano IS NOT NULL AND periodo IS NOT NULL ORDER BY ano,periodo,prioridade;
CREATE OR REPLACE VIEW dw.v_leciona AS
 WITH nomes_professor AS MATERIALIZED (
 SELECT dw.codigo(nome) nome,CASE WHEN count(*)=1 THEN min(chave_natural) END chave_natural
 FROM dw.v_professor WHERE fonte='CSV_UFS' GROUP BY dw.codigo(nome)
 )
 -- Sempre usa a fonte vencedora da turma; uma associação removida no PG não reaparece da réplica Mongo.
 SELECT t.chave_turma,'OP:'||dw.codigo(l.j->>'mat_professor') chave_professor
 FROM dw.v_turma t JOIN dw.raw l ON l.entidade='leciona' AND l.fonte=t.fonte AND l.j->>'id_turma'=t.j->>'id_turma'
 WHERE t.fonte='RELACIONAL'
 UNION
 SELECT t.chave_turma,'OP:'||dw.codigo(p.value) FROM dw.v_turma t,
 LATERAL jsonb_array_elements_text(coalesce(t.j->'professores','[]'::jsonb)) p WHERE t.fonte='MONGODB'
 UNION
 SELECT t.chave_turma,
 coalesce(p.chave_natural, 'CSV:SEM_CADASTRO:'||dw.codigo(n.nome))
 FROM dw.v_turma t,LATERAL regexp_split_to_table(t.j->>'docentes',',\s*') n(nome)
 LEFT JOIN nomes_professor p ON p.nome=dw.codigo(n.nome)
 WHERE t.fonte='CSV_UFS' AND dw.texto(n.nome) IS NOT NULL;
CREATE OR REPLACE VIEW dw.v_cursa AS
 SELECT t.chave_turma,c.j->>'mat_estudante' estudante,dw.numero(c.j->>'nota') nota
 FROM dw.v_turma t JOIN dw.raw c ON c.entidade='cursa' AND c.fonte=t.fonte AND c.j->>'id_turma'=t.j->>'id_turma'
 WHERE t.fonte='RELACIONAL'
 UNION ALL
 SELECT t.chave_turma,c.value->>'mat_estudante',dw.numero(c.value->>'nota')
 FROM dw.v_turma t,LATERAL jsonb_array_elements(coalesce(t.j->'matriculas','[]'::jsonb)) c
 WHERE t.fonte='MONGODB';

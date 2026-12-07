-- Preparação administrativa. O ETL apenas lê as views e manipula linhas.
CREATE OR REPLACE FUNCTION dw.texto(v text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT NULLIF(NULLIF(trim(v),''),'null')
$$;
CREATE OR REPLACE FUNCTION dw.codigo(v text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT upper(dw.texto(v))
$$;
CREATE OR REPLACE FUNCTION dw.numero(v text) RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
 WITH literal AS (
  -- MongoDB Input usa Extended JSON para Decimal128; não descarte a nota.
  SELECT CASE WHEN v IS JSON OBJECT THEN coalesce(v::jsonb->>'$numberDecimal',
   v::jsonb->>'$numberDouble',v::jsonb->>'$numberInt',v::jsonb->>'$numberLong') ELSE v END valor
 ), normalizado AS (SELECT replace(trim(valor),',','.') valor FROM literal)
 SELECT CASE WHEN valor ~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$'
 THEN valor::numeric END FROM normalizado
$$;
-- Somente estas identidades têm proveniência compartilhada comprovada pelo
-- dump oficial (SHA256 registrado no seed). IDs criados depois são locais à fonte.
CREATE OR REPLACE FUNCTION dw.chave_operacional(entidade text,id text,fonte text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT CASE WHEN
 (entidade='professor' AND id=ANY(ARRAY['P100','P200','P300','P400','P500','P600','P700','P800','P900','P1000','P1100','P1200','P1300','P1400','P1500']))
 OR (entidade='turma' AND id=ANY(ARRAY['1','2','3','4','5','6','7','8','9','10','11','12','13','14','15','16','17','18','19','20','21','22','23','24','25','26','27']))
 THEN 'OP:'||id ELSE fonte||':'||id END
$$;
CREATE OR REPLACE FUNCTION dw.fonte_extraida(origem text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM dw.staging_raw WHERE fonte=origem AND entidade='_extracao' AND payload::jsonb->>'completa'='true')
$$;
CREATE OR REPLACE FUNCTION dw.identidade(entidade text,fonte text,j jsonb) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT CASE entidade
 WHEN 'usuario' THEN j->>'cpf'
 WHEN 'professor' THEN CASE WHEN fonte='CSV_UFS' THEN 'CSV:'||dw.codigo(j->>'nome')||'|'||coalesce(dw.codigo(j->>'lotacao'),'') ELSE dw.chave_operacional(entidade,j->>'mat_professor',fonte) END
 WHEN 'departamento' THEN CASE WHEN fonte='CSV_UFS' THEN dw.codigo(j->>'sigla') ELSE j->>'cod_depto' END
 WHEN 'disciplina' THEN CASE WHEN fonte='CSV_UFS' THEN dw.codigo(j->>'codigo') ELSE j->>'cod_disc' END
 -- O CSV não publica ID único de oferta: linhas diferentes com o mesmo código
 -- podem ser ofertas legítimas distintas. O fingerprint conserva a publicação;
 -- somente cópias JSON idênticas são deduplicadas. Não representa uma versão temporal.
 WHEN 'turma' THEN CASE WHEN fonte='CSV_UFS' THEN 'CSV:'||concat_ws('|',dw.codigo(j->>'codigo_componente'),dw.codigo(j->>'codigo_turma'),j->>'ano',j->>'periodo',dw.codigo(j->>'campus_turma'),dw.codigo(j->>'tipo'))||'|PUB:'||md5(j::text) ELSE dw.chave_operacional(entidade,j->>'id_turma',fonte) END
 WHEN 'semestre' THEN concat_ws('|',j->>'ano',j->>'semestre')
 WHEN 'leciona' THEN concat_ws('|',j->>'id_turma',j->>'mat_professor')
 WHEN 'cursa' THEN concat_ws('|',j->>'id_turma',j->>'mat_estudante')
 WHEN 'alocacao' THEN concat_ws('|',j->>'id_turma',j->>'id_horario')
 WHEN 'plano' THEN concat_ws('|',j->>'mat_estudante',j->>'ano')
 WHEN 'estudante' THEN j->>'mat_estudante'
 ELSE coalesce(j->>'idcurso',j->>'idvinculo',j->>'id_projeto',j->>'id_sala',j->>'id_horario') END
$$;
CREATE OR REPLACE VIEW dw.raw AS
 SELECT fonte,entidade,payload::jsonb j,
 CASE fonte WHEN 'CSV_UFS' THEN 1 WHEN 'RELACIONAL' THEN 2 ELSE 3 END prioridade
 FROM dw.staging_raw;
CREATE OR REPLACE VIEW dw.v_departamento AS
 SELECT DISTINCT ON (cod_depto) * FROM (
 SELECT CASE WHEN fonte='CSV_UFS' THEN dw.codigo(j->>'sigla') ELSE j->>'cod_depto' END cod_depto,
 dw.texto(j->>'nome') nome,fonte,coalesce(j->>'cod_depto',j->>'id_unidade',j->>'sigla') id_origem,prioridade
 FROM dw.raw WHERE entidade='departamento') x
 WHERE cod_depto IS NOT NULL ORDER BY cod_depto,prioridade,nome;
CREATE OR REPLACE VIEW dw.v_departamento_alias AS
 SELECT alias,min(cod_depto) cod_depto FROM (
 SELECT CASE WHEN r.fonte='CSV_UFS' THEN dw.codigo(a.alias) ELSE a.alias END alias,
 CASE WHEN r.fonte='CSV_UFS' THEN dw.codigo(r.j->>'sigla') ELSE r.j->>'cod_depto' END cod_depto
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
 ELSE dw.chave_operacional('professor',j->>'mat_professor',r.fonte) END chave_natural,
 coalesce(j->>'mat_professor',j->>'siape') mat_professor,
 coalesce(dw.texto(j->>'nome'),u.nome) nome,
 coalesce(j->>'departamento',d.cod_depto) departamento
 FROM dw.raw r LEFT JOIN usuarios u ON u.fonte=r.fonte AND u.cpf=r.j->>'cpf'
 LEFT JOIN nomes_departamento d ON d.nome=dw.codigo(r.j->>'lotacao') WHERE entidade='professor'
 AND NOT (r.fonte='MONGODB' AND dw.chave_operacional('professor',r.j->>'mat_professor',r.fonte) LIKE 'OP:%'
 AND dw.fonte_extraida('RELACIONAL') AND NOT EXISTS(SELECT 1 FROM dw.raw pg WHERE pg.entidade='professor' AND pg.fonte='RELACIONAL' AND pg.j->>'mat_professor'=r.j->>'mat_professor')))
 SELECT DISTINCT ON (chave_natural) chave_natural,mat_professor,nome,
 CASE dw.codigo(j->>'tipo_jornada_trabalho') WHEN 'DEDICAÇÃO EXCLUSIVA' THEN 'DE' WHEN '20 HORAS' THEN '20h' WHEN '40 HORAS' THEN '40h' ELSE dw.texto(j->>'tipo_jornada_trabalho') END jornada,
 dw.texto(j->>'formacao') formacao,departamento,fonte,
 CASE WHEN fonte='CSV_UFS' THEN chave_natural ELSE mat_professor END id_origem,prioridade
 FROM p WHERE chave_natural IS NOT NULL ORDER BY chave_natural,prioridade,nome;
CREATE OR REPLACE VIEW dw.v_disciplina AS
 WITH aliases AS MATERIALIZED (SELECT * FROM dw.v_departamento_alias)
 SELECT DISTINCT ON (cod_disc) * FROM (
 SELECT CASE WHEN fonte='CSV_UFS' THEN dw.codigo(j->>'codigo') ELSE j->>'cod_disc' END cod_disc,
 dw.texto(j->>'nome') nome,
 CASE WHEN fonte='CSV_UFS' THEN coalesce(a.cod_depto,dw.codigo(j->>'departamento')) ELSE j->>'depto_responsavel' END departamento,
 dw.numero(coalesce(j->>'creditos',j->>'cr_total')) creditos,
 dw.codigo(j->>'nivel') nivel,fonte,coalesce(j->>'cod_disc',j->>'id_componente',j->>'codigo') id_origem,prioridade
 FROM dw.raw r LEFT JOIN aliases a ON a.alias=dw.codigo(coalesce(r.j->>'depto_responsavel',r.j->>'departamento')) WHERE entidade='disciplina') x
 WHERE cod_disc IS NOT NULL ORDER BY cod_disc,prioridade,CASE WHEN nivel='G' THEN 0 ELSE 1 END,id_origem,nome;
CREATE OR REPLACE VIEW dw.v_turma AS
 WITH csv_disciplinas AS MATERIALIZED (
 SELECT dw.codigo(j->>'codigo') cod_disc,dw.codigo(j->>'nome') nome,dw.codigo(j->>'nivel') nivel
 FROM dw.raw WHERE fonte='CSV_UFS' AND entidade='disciplina'
 ), codigos_ambiguos AS MATERIALIZED (
 SELECT cod_disc FROM csv_disciplinas GROUP BY cod_disc HAVING count(DISTINCT nivel)>1
 ), graduacao AS MATERIALIZED (
 SELECT cod_disc,nome FROM csv_disciplinas GROUP BY cod_disc,nome HAVING bool_and(nivel='G')
 ), t AS (
 -- Mantém somente os atributos analíticos no sort de deduplicação. O JSON
 -- completo continua em staging_raw para auditoria, sem inflar arquivos temporários.
 SELECT r.fonte,r.entidade,
 jsonb_strip_nulls(jsonb_build_object('id_turma',j->'id_turma','professores',j->'professores',
 'matriculas',j->'matriculas','docentes',j->'docentes','matriculados',j->'matriculados',
 'componente_curricular',j->'componente_curricular')) j,r.prioridade,
 CASE WHEN fonte='CSV_UFS' THEN dw.codigo(j->>'codigo_componente') ELSE j->>'cod_disc' END cod_disc,
 dw.numero(j->>'ano')::integer ano,dw.numero(coalesce(j->>'semestre',j->>'periodo'))::integer periodo,
 dw.identidade('turma',fonte,r.j) chave_turma,
 coalesce(j->>'id_turma',concat_ws('|',j->>'codigo_componente',j->>'codigo_turma',j->>'ano',j->>'periodo',j->>'campus_turma',j->>'tipo')) id_origem
 FROM dw.raw r WHERE entidade='turma'
 AND NOT (r.fonte='MONGODB' AND dw.chave_operacional('turma',r.j->>'id_turma',r.fonte) LIKE 'OP:%'
 AND dw.fonte_extraida('RELACIONAL') AND NOT EXISTS(SELECT 1 FROM dw.raw pg WHERE pg.entidade='turma' AND pg.fonte='RELACIONAL' AND pg.j->>'id_turma'=r.j->>'id_turma')))
 SELECT DISTINCT ON (chave_turma) t.* FROM t LEFT JOIN dw.v_disciplina d USING(cod_disc)
 LEFT JOIN codigos_ambiguos a USING(cod_disc)
 LEFT JOIN graduacao g ON g.cod_disc=t.cod_disc AND g.nome=dw.codigo(t.j->>'componente_curricular')
 WHERE (t.fonte<>'CSV_UFS' OR (t.ano BETWEEN 2020 AND 2026 AND d.nivel='G'
 AND (a.cod_disc IS NULL OR g.cod_disc IS NOT NULL)))
 AND (t.fonte='CSV_UFS' OR d.nivel IS NULL OR d.nivel='G')
 ORDER BY chave_turma,t.prioridade,t.j::text;
CREATE OR REPLACE VIEW dw.v_semestre AS
 SELECT DISTINCT ON (ano,periodo) ano,periodo,fonte,id_origem FROM (
 SELECT dw.numero(j->>'ano')::integer ano,dw.numero(j->>'semestre')::integer periodo,fonte,
 concat_ws('|',j->>'ano',j->>'semestre') id_origem,prioridade FROM dw.raw WHERE entidade='semestre'
 UNION ALL SELECT coalesce(ano,0),coalesce(periodo,0),fonte,concat_ws('|',ano,periodo),prioridade FROM dw.v_turma
 ) x WHERE ano IS NOT NULL AND periodo IS NOT NULL ORDER BY ano,periodo,prioridade;
CREATE OR REPLACE VIEW dw.v_leciona AS
 WITH turmas AS MATERIALIZED (
 SELECT chave_turma,fonte,j->>'id_turma' id_turma,
 j->'professores' professores,j->>'docentes' docentes FROM dw.v_turma
 ), nomes_professor AS MATERIALIZED (
 SELECT dw.codigo(nome) nome,CASE WHEN count(*)=1 THEN min(chave_natural) END chave_natural
 FROM dw.v_professor WHERE fonte='CSV_UFS' GROUP BY dw.codigo(nome)
 )
 -- Sempre usa a fonte vencedora da turma; uma associação removida no PG não reaparece da réplica Mongo.
 SELECT t.chave_turma,dw.chave_operacional('professor',l.j->>'mat_professor',t.fonte) chave_professor
 FROM turmas t JOIN dw.raw l ON l.entidade='leciona' AND l.fonte=t.fonte AND l.j->>'id_turma'=t.id_turma
 WHERE t.fonte='RELACIONAL'
 UNION
 SELECT t.chave_turma,dw.chave_operacional('professor',p.value,t.fonte) FROM turmas t,
 LATERAL jsonb_array_elements_text(coalesce(t.professores,'[]'::jsonb)) p WHERE t.fonte='MONGODB'
 UNION
 SELECT t.chave_turma,
 coalesce(p.chave_natural, 'CSV:SEM_CADASTRO:'||dw.codigo(n.nome))
 FROM turmas t,LATERAL regexp_split_to_table(t.docentes,',\s*') n(nome)
 LEFT JOIN nomes_professor p ON p.nome=dw.codigo(n.nome)
 WHERE t.fonte='CSV_UFS' AND dw.texto(n.nome) IS NOT NULL;
DROP VIEW IF EXISTS dw.v_cursa;

-- Compara apenas atributos analíticos, sem confundir BSON Date/_id com diferenças
-- de negócio. Associações são ordenadas e comparadas sem unir snapshots distintos.
CREATE OR REPLACE FUNCTION dw.atributos_origem(entidade text,origem text,doc jsonb) RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT jsonb_strip_nulls(CASE entidade
 WHEN 'usuario' THEN jsonb_build_object('nome',doc->>'nome')
 WHEN 'professor' THEN jsonb_build_object('cpf',doc->>'cpf','departamento',doc->>'departamento',
 'formacao',doc->>'formacao','jornada',doc->>'tipo_jornada_trabalho',
 'nome',(SELECT u.j->>'nome' FROM dw.raw u WHERE u.fonte=origem AND u.entidade='usuario' AND u.j->>'cpf'=doc->>'cpf' LIMIT 1))
 WHEN 'turma' THEN jsonb_build_object('cod_disc',doc->>'cod_disc','numero',doc->>'numero',
 'ano',doc->>'ano','semestre',doc->>'semestre',
 'professores',CASE WHEN origem='RELACIONAL' THEN coalesce((SELECT jsonb_agg(l.j->>'mat_professor' ORDER BY l.j->>'mat_professor') FROM dw.raw l WHERE l.fonte=origem AND l.entidade='leciona' AND l.j->>'id_turma'=doc->>'id_turma'),'[]'::jsonb)
 ELSE (SELECT coalesce(jsonb_agg(p.value ORDER BY p.value),'[]'::jsonb) FROM jsonb_array_elements_text(coalesce(doc->'professores','[]'::jsonb)) p) END,
 'matriculas',CASE WHEN origem='RELACIONAL' THEN coalesce((SELECT jsonb_agg(jsonb_build_object('mat_estudante',c.j->>'mat_estudante','nota',c.j->'nota') ORDER BY c.j->>'mat_estudante') FROM dw.raw c WHERE c.fonte=origem AND c.entidade='cursa' AND c.j->>'id_turma'=doc->>'id_turma'),'[]'::jsonb)
 ELSE (SELECT coalesce(jsonb_agg(c.value ORDER BY c.value->>'mat_estudante'),'[]'::jsonb) FROM jsonb_array_elements(coalesce(doc->'matriculas','[]'::jsonb)) c) END)
 END)
$$;
CREATE OR REPLACE VIEW dw.v_conflitos_fontes AS
 WITH origens AS MATERIALIZED (
 SELECT fonte,entidade,
 CASE entidade WHEN 'usuario' THEN j->>'cpf' WHEN 'professor' THEN j->>'mat_professor' ELSE j->>'id_turma' END id_origem,
 dw.identidade(entidade,fonte,j) chave,dw.atributos_origem(entidade,fonte,j) atributos
 FROM dw.raw WHERE fonte IN ('RELACIONAL','MONGODB') AND entidade IN ('usuario','professor','turma')
 ), pares AS (
 SELECT coalesce(p.entidade,m.entidade) entidade,coalesce(p.id_origem,m.id_origem) id_origem,
 p.chave chave_relacional,m.chave chave_mongodb,p.atributos atributos_relacionais,m.atributos atributos_mongodb,
 CASE WHEN p.chave IS NULL THEN 'AUSENTE_NA_FONTE_AUTORITATIVA'
 WHEN p.entidade IN ('professor','turma') AND p.chave<>m.chave THEN 'COLISAO_INDEPENDENTE'
 ELSE 'ATRIBUTOS_DIVERGENTES' END tipo
 FROM (SELECT * FROM origens WHERE fonte='RELACIONAL') p
 FULL JOIN (SELECT * FROM origens WHERE fonte='MONGODB') m USING(entidade,id_origem)
 WHERE (p.chave IS NOT NULL AND m.chave IS NOT NULL AND
 (p.atributos IS DISTINCT FROM m.atributos OR (p.entidade IN ('professor','turma') AND p.chave<>m.chave)))
 OR (p.chave IS NULL AND m.chave LIKE 'OP:%' AND dw.fonte_extraida('RELACIONAL'))
 )
 SELECT *,CASE tipo WHEN 'COLISAO_INDEPENDENTE' THEN 'Preservar as duas identidades locais, sem unir notas ou associações.'
 WHEN 'AUSENTE_NA_FONTE_AUTORITATIVA' THEN 'Não reintroduzir o espelho Mongo; revisar o registro preservado no staging.'
 ELSE 'Precedência PostgreSQL; alternativa Mongo preservada no staging.' END decisao
 FROM pares;

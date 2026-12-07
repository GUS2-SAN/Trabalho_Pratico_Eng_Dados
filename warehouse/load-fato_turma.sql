-- Carga snapshot: remove fatos excluídos das fontes; executada numa transação.
DELETE FROM dw.fato_turma;
INSERT INTO dw.fato_turma(chave_turma,sk_professor,sk_disciplina,sk_departamento,sk_semestre,
 numero_discentes_matriculados,media_notas,numero_aprovados,numero_reprovados,fonte_origem,id_origem)
WITH turmas AS MATERIALIZED (
 SELECT chave_turma,cod_disc,ano,periodo,fonte,id_origem,
 dw.numero(j->>'matriculados')::integer matriculados_csv,
 jsonb_typeof(j->'matriculas')='array' matriculas_conhecidas,
 j->>'id_turma' id_turma,j->'professores' professores,j->'matriculas' matriculas,
 j->>'docentes' docentes FROM dw.v_turma
), nomes_professor AS MATERIALIZED (
 SELECT dw.codigo(nome) nome,CASE WHEN count(*)=1 THEN min(chave_natural) END chave_natural
 FROM dw.v_professor WHERE fonte='CSV_UFS' GROUP BY dw.codigo(nome)
), leciona AS MATERIALIZED (
 SELECT t.chave_turma,dw.chave_operacional('professor',l.j->>'mat_professor',t.fonte) chave_professor
 FROM turmas t JOIN dw.raw l ON l.entidade='leciona' AND l.fonte=t.fonte AND l.j->>'id_turma'=t.id_turma
 WHERE t.fonte='RELACIONAL'
 UNION
 SELECT t.chave_turma,dw.chave_operacional('professor',p.value,t.fonte) FROM turmas t,
 LATERAL jsonb_array_elements_text(coalesce(t.professores,'[]'::jsonb)) p WHERE t.fonte='MONGODB'
 UNION
 SELECT t.chave_turma,coalesce(p.chave_natural,'CSV:SEM_CADASTRO:'||dw.codigo(n.nome))
 FROM turmas t,LATERAL regexp_split_to_table(t.docentes,',\s*') n(nome)
 LEFT JOIN nomes_professor p ON p.nome=dw.codigo(n.nome)
 WHERE t.fonte='CSV_UFS' AND dw.texto(n.nome) IS NOT NULL
), cursa AS (
 SELECT t.chave_turma,dw.numero(c.j->>'nota') nota FROM turmas t
 JOIN dw.raw c ON c.entidade='cursa' AND c.fonte=t.fonte AND c.j->>'id_turma'=t.id_turma
 WHERE t.fonte='RELACIONAL'
 UNION ALL
 SELECT t.chave_turma,dw.numero(c.value->>'nota') FROM turmas t,
 LATERAL jsonb_array_elements(coalesce(t.matriculas,'[]'::jsonb)) c WHERE t.fonte='MONGODB'
),
metricas AS MATERIALIZED (
 SELECT chave_turma,count(*)::integer matriculados,count(nota)::integer notas_disponiveis,avg(nota) media,
 count(*) FILTER(WHERE nota>=5)::integer aprovados,count(*) FILTER(WHERE nota<5)::integer reprovados
 FROM cursa GROUP BY chave_turma
)
SELECT t.chave_turma,p.sk_professor,d.sk_disciplina,u.sk_departamento,s.sk_semestre,
 CASE WHEN t.fonte='CSV_UFS' THEN t.matriculados_csv
 ELSE coalesce(m.matriculados,CASE WHEN t.fonte='RELACIONAL' OR t.matriculas_conhecidas THEN 0 END) END,
 CASE WHEN t.fonte='CSV_UFS' THEN NULL ELSE m.media END,
 CASE WHEN t.fonte<>'CSV_UFS' AND m.notas_disponiveis>0 THEN m.aprovados END,
 CASE WHEN t.fonte<>'CSV_UFS' AND m.notas_disponiveis>0 THEN m.reprovados END,
 t.fonte,t.id_origem
FROM turmas t
LEFT JOIN leciona l USING(chave_turma)
JOIN dw.dim_professor p ON p.chave_natural=coalesce(l.chave_professor,'DESCONHECIDO')
JOIN dw.dim_disciplina d ON d.cod_disc=t.cod_disc
JOIN dw.dim_departamento u ON u.cod_depto=coalesce(d.codigo_departamento_responsavel,'DESCONHECIDO')
JOIN dw.dim_semestre s ON s.ano=coalesce(t.ano,0) AND s.periodo=coalesce(t.periodo,0)
LEFT JOIN metricas m USING(chave_turma);
DELETE FROM dw.linhagem;
INSERT INTO dw.linhagem(entidade,chave_natural,fonte_origem,id_origem)
SELECT DISTINCT entidade,dw.identidade(entidade,fonte,j),fonte,dw.identidade(entidade,fonte,j)
FROM dw.raw WHERE dw.identidade(entidade,fonte,j) IS NOT NULL
UNION
SELECT 'leciona',concat_ws('|',r.j->>'id_turma',p.value),'MONGODB',concat_ws('|',r.j->>'id_turma',p.value)
FROM dw.raw r,LATERAL jsonb_array_elements_text(coalesce(r.j->'professores','[]'::jsonb)) p
WHERE r.fonte='MONGODB' AND r.entidade='turma'
UNION
SELECT 'cursa',concat_ws('|',r.j->>'id_turma',m.value->>'mat_estudante'),'MONGODB',concat_ws('|',r.j->>'id_turma',m.value->>'mat_estudante')
FROM dw.raw r,LATERAL jsonb_array_elements(coalesce(r.j->'matriculas','[]'::jsonb)) m
WHERE r.fonte='MONGODB' AND r.entidade='turma'
ON CONFLICT DO NOTHING;

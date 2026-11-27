-- Carga snapshot: remove fatos excluídos das fontes; executada numa transação.
DELETE FROM dw.fato_turma;
INSERT INTO dw.fato_turma(chave_turma,sk_professor,sk_disciplina,sk_departamento,sk_semestre,
 numero_discentes_matriculados,media_notas,numero_aprovados,numero_reprovados,fonte_origem,id_origem)
SELECT t.chave_turma,p.sk_professor,d.sk_disciplina,u.sk_departamento,s.sk_semestre,
 CASE WHEN t.fonte='CSV_UFS' THEN dw.numero(t.j->>'matriculados')::integer ELSE coalesce(m.matriculados,0) END,
 CASE WHEN t.fonte='CSV_UFS' THEN NULL ELSE m.media END,
 CASE WHEN t.fonte='CSV_UFS' THEN NULL ELSE coalesce(m.aprovados,0) END,
 CASE WHEN t.fonte='CSV_UFS' THEN NULL ELSE coalesce(m.reprovados,0) END,
 t.fonte,t.id_origem
FROM dw.v_turma t
LEFT JOIN dw.v_leciona l USING(chave_turma)
JOIN dw.dim_professor p ON p.chave_natural=coalesce(l.chave_professor,'DESCONHECIDO')
JOIN dw.dim_disciplina d ON d.cod_disc=t.cod_disc
JOIN dw.dim_departamento u ON u.cod_depto=coalesce(d.codigo_departamento_responsavel,'DESCONHECIDO')
JOIN dw.dim_semestre s ON s.ano=coalesce(t.ano,0) AND s.periodo=coalesce(t.periodo,0)
LEFT JOIN (SELECT chave_turma,count(*)::integer matriculados,avg(nota) media,
 count(*) FILTER(WHERE nota>=5)::integer aprovados,count(*) FILTER(WHERE nota<5)::integer reprovados
 FROM dw.v_cursa GROUP BY chave_turma) m USING(chave_turma);
DELETE FROM dw.linhagem;
INSERT INTO dw.linhagem(entidade,chave_natural,fonte_origem,id_origem)
SELECT DISTINCT entidade,
 CASE entidade WHEN 'departamento' THEN dw.codigo(coalesce(j->>'cod_depto',j->>'sigla'))
 WHEN 'disciplina' THEN dw.codigo(coalesce(j->>'cod_disc',j->>'codigo'))
 WHEN 'professor' THEN CASE WHEN fonte='CSV_UFS' THEN 'CSV:'||dw.codigo(j->>'nome')||'|'||coalesce(dw.codigo(j->>'lotacao'),'') ELSE 'OP:'||dw.codigo(j->>'mat_professor') END
 ELSE coalesce(j->>'id_turma',j->>'codigo_turma',j->>'ano',j->>'cpf','SEM_CHAVE') END,
 fonte,coalesce(j->>'id_turma',j->>'id_componente',j->>'cod_disc',j->>'codigo',j->>'cod_depto',j->>'id_unidade',j->>'mat_professor',j->>'siape',j->>'cpf',j->>'ano','SEM_CHAVE')
FROM dw.raw WHERE entidade IN ('departamento','disciplina','professor','turma','semestre','usuario')
ON CONFLICT DO NOTHING;

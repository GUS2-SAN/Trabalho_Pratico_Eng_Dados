SELECT 'dim_departamento' tabela,count(*) quantidade FROM dw.dim_departamento
UNION ALL SELECT 'dim_professor',count(*) FROM dw.dim_professor
UNION ALL SELECT 'dim_disciplina',count(*) FROM dw.dim_disciplina
UNION ALL SELECT 'dim_semestre',count(*) FROM dw.dim_semestre
UNION ALL SELECT 'fato_turma',count(*) FROM dw.fato_turma;
SELECT chave_turma,sk_professor,count(*) FROM dw.fato_turma
GROUP BY chave_turma,sk_professor HAVING count(*)>1;
SELECT f.* FROM dw.fato_turma f
LEFT JOIN dw.dim_professor p USING(sk_professor)
LEFT JOIN dw.dim_disciplina d USING(sk_disciplina)
LEFT JOIN dw.dim_departamento u USING(sk_departamento)
LEFT JOIN dw.dim_semestre s USING(sk_semestre)
WHERE p.sk_professor IS NULL OR d.sk_disciplina IS NULL
  OR u.sk_departamento IS NULL OR s.sk_semestre IS NULL;
SELECT * FROM dw.fato_turma WHERE numero_aprovados+numero_reprovados>numero_discentes_matriculados;
SELECT fonte_origem,count(*) FROM dw.fato_turma GROUP BY fonte_origem;
SELECT fonte_origem,entidade,count(*) FROM dw.linhagem GROUP BY fonte_origem,entidade ORDER BY 1,2;
SELECT * FROM dw.linhagem ORDER BY entidade,chave_natural,fonte_origem LIMIT 20;

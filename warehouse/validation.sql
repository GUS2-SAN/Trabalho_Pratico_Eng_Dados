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
-- Ausência de notas exige as três métricas NULL; zero é resultado calculado.
SELECT * FROM dw.fato_turma
WHERE (media_notas IS NULL) <> (numero_aprovados IS NULL)
   OR (media_notas IS NULL) <> (numero_reprovados IS NULL)
   OR (fonte_origem='CSV_UFS' AND
       (media_notas IS NOT NULL OR numero_aprovados IS NOT NULL OR numero_reprovados IS NOT NULL));
SELECT f.* FROM dw.fato_turma f JOIN dw.dim_semestre s USING(sk_semestre)
WHERE f.fonte_origem='CSV_UFS' AND s.ano NOT BETWEEN 2020 AND 2026;
SELECT fonte_origem,count(*) FROM dw.fato_turma GROUP BY fonte_origem;
SELECT fonte,entidade,count(*) FROM dw.staging_raw GROUP BY fonte,entidade ORDER BY 1,2;
-- Uma linha por turma antes de somar: não duplica matrículas por docente.
WITH turmas AS (
 SELECT chave_turma,max(numero_discentes_matriculados) matriculados,
 max(numero_aprovados) aprovados,max(numero_reprovados) reprovados
 FROM dw.fato_turma GROUP BY chave_turma
)
SELECT count(*) turmas,count(matriculados) turmas_com_total_conhecido,
 count(*) FILTER(WHERE matriculados IS NULL) turmas_com_total_desconhecido,
 sum(matriculados) matriculas_conhecidas,
 count(aprovados) turmas_com_notas,sum(aprovados) aprovacoes_conhecidas,
 sum(reprovados) reprovacoes_conhecidas FROM turmas;
SELECT tipo,count(*) FROM dw.v_conflitos_fontes GROUP BY tipo ORDER BY tipo;
SELECT * FROM dw.v_conflitos_fontes ORDER BY entidade,id_origem LIMIT 20;
SELECT 'departamento' dimensao,count(*) inferidos FROM dw.dim_departamento WHERE fonte_origem='INFERIDO'
UNION ALL SELECT 'professor',count(*) FROM dw.dim_professor WHERE fonte_origem='INFERIDO'
UNION ALL SELECT 'disciplina',count(*) FROM dw.dim_disciplina WHERE fonte_origem='INFERIDO';
SELECT fonte_origem,entidade,count(*) FROM dw.linhagem GROUP BY fonte_origem,entidade ORDER BY 1,2;
SELECT * FROM dw.linhagem ORDER BY entidade,chave_natural,fonte_origem LIMIT 20;
-- Faz dw:verify terminar com erro se encontrar inconsistência semântica.
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM dw.fato_turma
 WHERE (media_notas IS NULL) <> (numero_aprovados IS NULL)
    OR (media_notas IS NULL) <> (numero_reprovados IS NULL)
    OR numero_aprovados+numero_reprovados>numero_discentes_matriculados
    OR (fonte_origem='CSV_UFS' AND
        (media_notas IS NOT NULL OR numero_aprovados IS NOT NULL OR numero_reprovados IS NOT NULL)))
 OR EXISTS (SELECT 1 FROM dw.fato_turma f JOIN dw.dim_semestre s USING(sk_semestre)
            WHERE f.fonte_origem='CSV_UFS' AND s.ano NOT BETWEEN 2020 AND 2026)
 THEN RAISE EXCEPTION 'Validação DW: métricas ou período CSV inconsistentes.';
 END IF;
END $$;

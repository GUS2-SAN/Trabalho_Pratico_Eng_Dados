-- Restrito ao schema analítico; não toca nas fontes.
TRUNCATE dw.fato_turma, dw.dim_professor, dw.dim_disciplina,
  dw.dim_departamento, dw.dim_semestre, dw.linhagem, dw.staging_raw RESTART IDENTITY;

INSERT INTO dw.dim_disciplina(cod_disc,nome,codigo_departamento_responsavel,numero_creditos,fonte_origem,id_origem)
SELECT cod_disc,nome,departamento,creditos,fonte,id_origem FROM dw.v_disciplina
ON CONFLICT(cod_disc) DO UPDATE SET nome=excluded.nome,codigo_departamento_responsavel=excluded.codigo_departamento_responsavel,
numero_creditos=excluded.numero_creditos,fonte_origem=excluded.fonte_origem,id_origem=excluded.id_origem;
INSERT INTO dw.dim_disciplina(cod_disc,nome,fonte_origem,id_origem)
SELECT DISTINCT cod_disc,'Não informado','INFERIDO',cod_disc FROM dw.v_turma WHERE cod_disc IS NOT NULL
ON CONFLICT(cod_disc) DO NOTHING;

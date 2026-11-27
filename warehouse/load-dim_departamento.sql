INSERT INTO dw.dim_departamento(cod_depto,nome,fonte_origem,id_origem)
SELECT cod_depto,nome,fonte,id_origem FROM dw.v_departamento
ON CONFLICT(cod_depto) DO UPDATE SET nome=excluded.nome,fonte_origem=excluded.fonte_origem,id_origem=excluded.id_origem;
-- Membros inferidos conservam fatos quando uma dimensão tem referência nula ou não publicada.
INSERT INTO dw.dim_departamento(cod_depto,nome,fonte_origem,id_origem)
SELECT DISTINCT coalesce(departamento,'DESCONHECIDO'),'Não informado','INFERIDO',coalesce(departamento,'DESCONHECIDO') FROM (
 SELECT departamento FROM dw.v_disciplina UNION SELECT departamento FROM dw.v_professor
 UNION SELECT NULL::text) x
ON CONFLICT(cod_depto) DO NOTHING;

INSERT INTO dw.dim_semestre(ano,periodo,fonte_origem,id_origem)
SELECT ano,periodo,fonte,id_origem FROM dw.v_semestre
ON CONFLICT(ano,periodo) DO UPDATE SET fonte_origem=excluded.fonte_origem,id_origem=excluded.id_origem;

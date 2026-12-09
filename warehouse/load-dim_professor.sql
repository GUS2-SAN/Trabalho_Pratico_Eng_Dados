INSERT INTO dw.dim_professor(chave_natural,mat_professor_origem,nome,tipo_jornada_trabalho,formacao,codigo_departamento_lotacao,nome_departamento_lotacao,fonte_origem,id_origem)
SELECT p.chave_natural,p.mat_professor,p.nome,p.jornada,p.formacao,p.departamento,d.nome,p.fonte,p.id_origem
FROM dw.v_professor p LEFT JOIN dw.dim_departamento d ON d.cod_depto=p.departamento
ON CONFLICT(chave_natural) DO UPDATE SET mat_professor_origem=excluded.mat_professor_origem,nome=excluded.nome,
tipo_jornada_trabalho=excluded.tipo_jornada_trabalho,formacao=excluded.formacao,
codigo_departamento_lotacao=excluded.codigo_departamento_lotacao,nome_departamento_lotacao=excluded.nome_departamento_lotacao,
fonte_origem=excluded.fonte_origem,id_origem=excluded.id_origem;
INSERT INTO dw.dim_professor(chave_natural,mat_professor_origem,nome,fonte_origem,id_origem)
SELECT DISTINCT chave_professor,chave_professor,
 CASE WHEN chave_professor LIKE 'CSV:SEM_CADASTRO:%' THEN substr(chave_professor,18) ELSE 'Não informado' END,
 'INFERIDO',chave_professor FROM (SELECT chave_professor FROM dw.v_leciona UNION SELECT 'DESCONHECIDO') x
WHERE NOT EXISTS (SELECT 1 FROM dw.dim_professor p WHERE p.chave_natural=x.chave_professor)
ON CONFLICT(chave_natural) DO NOTHING;

-- INSERTs explícitos do dump não avançam as sequências. Ajusta somente estado,
-- preservando schema, dados, domínios, restrições e defaults oficiais.
SELECT setval('universidade.seq_turma',coalesce(max(id_turma),1),count(*)>0) FROM universidade.turma;
SELECT setval(pg_get_serial_sequence('universidade.curso','idcurso'),coalesce(max(idcurso),1),count(*)>0) FROM universidade.curso;
SELECT setval(pg_get_serial_sequence('universidade.vinculo','idvinculo'),coalesce(max(idvinculo),1),count(*)>0) FROM universidade.vinculo;
SELECT setval(pg_get_serial_sequence('universidade.sala','id_sala'),coalesce(max(id_sala),1),count(*)>0) FROM universidade.sala;
SELECT setval(pg_get_serial_sequence('universidade.horario','id_horario'),coalesce(max(id_horario),1),count(*)>0) FROM universidade.horario;

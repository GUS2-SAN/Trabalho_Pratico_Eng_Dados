SELECT table_name FROM information_schema.tables WHERE table_schema='universidade' ORDER BY table_name;
SELECT typname,typtypmod FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
WHERE n.nspname='universidade' AND typname IN ('matricula','tipo_cpf');
SELECT c.conname,pg_get_constraintdef(c.oid) FROM pg_constraint c
JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname='universidade' ORDER BY c.conname;
SELECT 'usuario' entidade,count(*) FROM universidade.usuario
UNION ALL SELECT 'professor',count(*) FROM universidade.professor
UNION ALL SELECT 'turma',count(*) FROM universidade.turma
UNION ALL SELECT 'leciona',count(*) FROM universidade.leciona;

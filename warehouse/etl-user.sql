-- Executar como administrador do DW. Defina a senha fora deste arquivo:
-- psql: \password ufs_etl
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ufs_etl') THEN
    CREATE ROLE ufs_etl LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
END $$;
DO $$ BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO ufs_etl',current_database());
END $$;
GRANT USAGE ON SCHEMA dw TO ufs_etl;
GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA dw TO ufs_etl;
GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA dw TO ufs_etl;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA dw TO ufs_etl;
ALTER DEFAULT PRIVILEGES IN SCHEMA dw GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO ufs_etl;
ALTER DEFAULT PRIVILEGES IN SCHEMA dw GRANT USAGE,SELECT ON SEQUENCES TO ufs_etl;
ALTER DEFAULT PRIVILEGES IN SCHEMA dw GRANT EXECUTE ON FUNCTIONS TO ufs_etl;
-- DELETE é necessário para reconciliar remoções na carga completa e renovar staging.
-- Não conceder TRUNCATE/CREATE: dw:reset é uma operação administrativa separada.

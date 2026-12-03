# Fonte relacional oficial

`universidade.sql` é uma cópia byte a byte do arquivo fornecido pelo professor. Domínios, enums, nomes (`data_fom`), PKs, UNIQUEs, CHECKs e ações das FKs foram preservados. O SHA256 também consta em `database/nosql/seed-data.json` e é conferido por `npm run lint`.

Configure `PG_SOURCE_*` no `.env` da raiz e execute `npm run db:relational:reset`. Esse comando reinicializa **somente o schema universidade do database configurado**. A ordem é:

1. `bootstrap.sql`: cria um schema vazio porque o dump começa com `DROP SCHEMA` sem `IF EXISTS`.
2. `universidade.sql`: restaura integralmente a fonte oficial.
3. `post-restore.sql`: avança as sequências após os IDs explícitos do dump, permitindo novas inclusões.

`npm run db:relational:verify` lista as tabelas, domínios, restrições e contagens. O Docker executa esses mesmos três arquivos ao criar um volume novo. O reset de um banco já modificado deve ser solicitado conscientemente pelo operador.

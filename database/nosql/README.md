# Banco documental reproduzível

Execute a partir da raiz, no database explicitamente selecionado pela URI. Requer `mongosh` no PATH ou o container de desenvolvimento.

1. `01-collections.js`: cria as coleções.
2. `02-validators.js`: instala `$jsonSchema` e expressões de unicidade dentro dos documentos.
3. `03-indexes.js`: instala chaves naturais, compostas e índices UNIQUE parciais.
4. `04-seed.js`: aplica por UPSERT os dados do dump oficial.
5. `05-validation-tests.js`: tenta inserir documentos inválidos e exige erro 121/11000.

`reset.js` executa essa sequência após remover somente as coleções desta modelagem; exige `ALLOW_DATABASE_RESET=true` e recusa `admin`, `local`, `config`. O helper raiz `npm run db:nosql:reset` prepara a execução.

Para executar sem o helper, disponibilize `MONGO_URI` em seu shell e passe-a ao `mongosh` sem registrá-la em arquivos versionados. Os scripts usam `database/nosql` relativamente à raiz; opcionalmente configure `NOSQL_SCRIPTS_DIR`. Conexões com credenciais devem ser mantidas no ambiente local, nunca no Git ou em histórico compartilhado.

`seed-data.json` contém somente os INSERTs/UPDATEs do SQL oficial, incluindo arrays, datas, chefes e notas nulas. A precisão `DECIMAL(2)` do MC é reproduzida. O SHA256 identifica o SQL de origem. Regeração:

```bash
python database/nosql/export-seed.py
```

Leciona é `turmas.professores[]`; cursa é `turmas.matriculas[]`. Salas, horários e alocações estão representados com validators/índices mesmo quando não possuem linhas no dump oficial. Referências não são FKs nativas: passe pelos serviços da API e execute o teste de integração para demonstrar rejeição de referências inexistentes. Escritas administrativas diretas devem seguir a mesma política e ser auditadas.

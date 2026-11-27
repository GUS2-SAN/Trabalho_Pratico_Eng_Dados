# Parte 1 — API relacional

Express 5, TypeScript e `pg`, com SQL visível e parametrizado. O schema é exclusivamente `universidade`, restaurado de `database/relational/universidade.sql`. Não há ORM nem migração que altere o modelo oficial.

Copie `.env.example` para `.env`, configure a conexão e execute, na raiz:

```sh
npm run dev --workspace @ufs/api-relational
```

`DATABASE_URL` define a conexão completa. Alternativamente, use `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD`. RDS usa `PGSSL=true` e, se necessário, `PGSSL_CA` com o certificado da CA. A verificação TLS permanece habilitada. `PORT` padrão: 3001.

| Recurso | Coleção | Item |
| --- | --- | --- |
| Usuários | `/api/relacional/usuarios` | `/api/relacional/usuarios/:cpf` |
| Professores | `/api/relacional/professores` | `/api/relacional/professores/:matricula` |
| Turmas | `/api/relacional/turmas` | `/api/relacional/turmas/:id` |
| Leciona | `/api/relacional/leciona` | `/api/relacional/leciona/:idTurma/:matProfessor` |

Coleções aceitam `GET`, `POST`; itens aceitam `GET`, `PUT`, `DELETE`. Listagens retornam arrays, itens retornam objetos e exclusão retorna 204. `PUT` substitui os atributos: opcionais omitidos tornam-se NULL. Chaves omitidas preservam a chave da URL; chaves fornecidas permitem atualização e o PostgreSQL aplica `ON UPDATE CASCADE`. `senha` é somente escrita: omiti-la em uma edição preserva seu valor, enviar NULL a remove. Não se usa este atributo acadêmico como autenticação.

Professor retorna `nome` e `nome_departamento`; turma retorna `nome_disciplina`; leciona retorna `disciplina`, `nome_disciplina`, `nome_professor`, `numero`, `ano`, `semestre`. `GET /api/relacional/departamentos`, `/disciplinas`, `/semestres` fornecem lookups. O semestre mantém `data_fom` como no dump. `GET /api/relacional/stats` retorna as quatro contagens. `GET /health` consulta efetivamente o PostgreSQL: 200 se conectado, 503 se indisponível.

`cpf` aceita inteiros de até 13 dígitos e é devolvido como texto para preservar precisão de `NUMERIC(13)`. Matrículas têm no máximo sete caracteres. A API não inventa restrições de salário positivo, CPF de exatamente 11 dígitos ou semestre limitado a 1/2. As FK, UNIQUE, PK e cascatas são garantidas pelo banco; seus erros são traduzidos para respostas úteis sem expor SQL ou dados de conexão.

As camadas ficam em `src/routes`, `controllers`, `services`, `repositories`, `validators`, `database`, `errors`. `server.ts` carrega configuração, cria o pool e inicia/encerra o servidor.

```sh
npm run build --workspace @ufs/api-relational
npm run lint --workspace @ufs/api-relational
npm run test --workspace @ufs/api-relational
```

Os testes de contrato usam uma conexão simulada para verificar HTTP, parametrização e tradução de erros. Para verificar restrições no PostgreSQL real, defina `TEST_DATABASE_URL` apontando para um banco com o dump oficial e repita os testes. O teste real usa transação com rollback, confirma CRUD, chave composta, UNIQUE de turma, FKs, cascatas de atualização/exclusão e SET NULL. Sequências PostgreSQL podem avançar mesmo com rollback, comportamento normal do banco.

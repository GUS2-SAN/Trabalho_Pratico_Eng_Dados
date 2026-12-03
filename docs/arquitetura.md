# Arquitetura

O monorepo separa as três partes do trabalho e compartilha apenas os contratos e domínios comuns. O SQL oficial é a fonte da estrutura relacional; ajustes de sequências após a restauração não alteram tabelas, domínios ou restrições.

```mermaid
flowchart LR
    Web[Next.js / React] --> Rel[API relacional · pg]
    Web --> NoSQL[API NoSQL · Mongoose]
    Rel --> PG[(PostgreSQL universidade)]
    NoSQL --> Mongo[(MongoDB universidade)]
    PG --> Hop[Apache Hop]
    Mongo --> Hop
    CSV[CSV oficiais UFS] --> Hop
    Hop --> DW[(PostgreSQL universidade_dw · schema dw)]
```

## Aplicações

| Aplicação | Porta | Responsabilidade |
| --- | --- | --- |
| `apps/web` | 3000 | Navegação própria de cada parte, formulários e consulta de status |
| `apps/api-relational` | 3001 | Usuários, professores, turmas, leciona e lookups de leitura |
| `apps/api-nosql` | 3002 | Usuários, estudantes, cursos, vínculos e manutenção de referências |

As APIs usam rotas, controllers, serviços, repositórios e validação. `server.ts` inicializa o serviço; as consultas SQL ficam visíveis nos repositórios. No MongoDB, serviços verificam referências e propagam as alterações de chave e exclusão permitidas. A modelagem completa está em [mongodb-modeling.md](mongodb-modeling.md).

O navegador chama o proxy do Next, que encaminha somente recursos permitidos para os endereços configurados no servidor. Nenhuma conexão de banco é enviada ao navegador. Listagens retornam arrays; itens retornam objetos; exclusões retornam 204. Erros seguem `{ "error": { "code": "...", "message": "..." } }`. `/health` consulta o banco de cada API.

A interface usa `/relacional`, `/nosql` e `/dw`. Cada CRUD oferece consulta individual, inclusão, edição, exclusão confirmada, busca e atualização da listagem. As FKs usam selects; ano/semestre é selecionado como par. Dashboards consultam `/stats`; online/offline vem de `/health`. Os endereços `RELATIONAL_API_URL` e `NOSQL_API_URL` pertencem apenas ao servidor Next. Tipos gerados, incluindo `next-env.d.ts`, são recriados por `next dev`, `next build` ou pelo `next typegen` executado no lint e não são versionados.

## Contratos das APIs

| Prefixo | Recurso | Chave do item |
| --- | --- | --- |
| `/api/relacional` | `usuarios` | `:cpf` |
| `/api/relacional` | `professores` | `:matricula` |
| `/api/relacional` | `turmas` | `:id` |
| `/api/relacional` | `leciona` | `:idTurma/:matProfessor` |
| `/api/nosql` | `usuarios` | `:cpf` |
| `/api/nosql` | `estudantes` | `:mat_estudante` |
| `/api/nosql` | `cursos` | `:idcurso` |
| `/api/nosql` | `vinculos` | `:idvinculo` |

Coleções aceitam GET/POST e itens GET/PUT/DELETE. PUT substitui opcionais omitidos por null; chaves e senha ausentes são preservadas. Senhas nunca são retornadas; null explícito remove a senha. Mudanças de chave propagam referências. O atributo acadêmico `senha` não implementa autenticação. IDs numéricos Mongo são gerados atomicamente quando omitidos.

No relacional, professor retorna `nome` e `nome_departamento`; turma retorna `nome_disciplina`; leciona retorna disciplina, professor, número e período. `/departamentos`, `/disciplinas` e `/semestres` são lookups de leitura. CPF segue NUMERIC(13), retorna texto e não exige onze dígitos; matrícula aceita até sete caracteres. O banco garante PK/UNIQUE/FK e cascatas; erros HTTP são traduzidos sem expor consultas ou conexões.

Cada aplicação pode ser executada separadamente com `npm run dev -w @ufs/web`, `@ufs/api-relational` ou `@ufs/api-nosql`; build, lint e test aceitam o mesmo seletor de workspace. A API relacional usa `DATABASE_URL` ou `PGHOST`/`PGPORT`/`PGDATABASE`/`PGUSER`/`PGPASSWORD`; RDS pode usar `PGSSL=true` e `PGSSL_CA`, com verificação TLS. A API Mongo usa `MONGO_URI` e `MONGO_TRANSACTIONS`, conforme a modelagem documental.

Os testes de contrato não precisam de bancos externos. `TEST_DATABASE_URL` habilita a integração PostgreSQL com rollback; sequências podem avançar apesar do rollback. `MONGO_TEST_URI` habilita a integração Mongo, que cria e remove um database `ufs_integration_*`. Sem essas variáveis, essas duas integrações são explicitamente ignoradas no teste comum; `npm run test:integration` usa bancos descartáveis. MongoDB real deve ser hospedado na AWS; Amazon DocumentDB não é assumido como substituto compatível.

## Integração

`database/` prepara as fontes; `warehouse/` define estrutura, carga e verificação; `etl/` contém os artefatos Apache Hop legíveis e versionados. A ordem é staging → departamento → professor/disciplina/semestre → fato. O DW usa usuário de carga próprio e database separado. Consulte [star-schema.md](star-schema.md) e [etl.md](etl.md) para grão, precedência, normalização e limites das fontes.

## Ambientes

Docker Compose fornece os três bancos locais. APIs e scripts recebem configuração por variáveis de ambiente; a mesma aplicação pode apontar para AWS. Segredos ficam nos arquivos locais ignorados ou no ambiente de implantação. Em MongoDB standalone, a fila de escrita protege uma única instância da API; atomicidade entre documentos exige replica set ou mongos. As restrições declarativas do PostgreSQL continuam sob responsabilidade do banco.

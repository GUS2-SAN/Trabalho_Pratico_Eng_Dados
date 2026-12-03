# Matriz de requisitos

Referência: enunciado **Trabalho Prático de Engenharia de Dados**, professor André Britto de Carvalho, e dump oficial copiado em `database/relational/universidade.sql`. O pedido de refatoração acrescenta organização, interface, testes e reprodutibilidade. “Implementado” identifica o código disponível; não substitui o ensaio com AWS e Apache Hop.

| Requisito | Implementação | Arquivo | Como testar | Status |
| --- | --- | --- | --- | --- |
| Parte 1: CRUD usuário | `/api/relacional/usuarios` | `apps/api-relational/src/repositories/entities.ts` | Interface e `test/relational.test.mjs` | Implementado; teste local |
| Parte 1: CRUD professor | `/professores`, JOIN usuário/departamento | Mesmo repositório relacional | CRUD, enum inválido e FK inexistente | Implementado; teste local |
| Parte 1: CRUD turma | `/turmas`, disciplina e semestre | Mesmo repositório relacional | UNIQUE da oferta e FK composta | Implementado; teste local |
| Parte 1: CRUD leciona | `/leciona/:idTurma/:matProfessor` | Mesmo repositório relacional | GET/PUT/DELETE com as duas chaves | Implementado; teste local |
| Todas as tabelas e restrições oficiais | Cópia integral do dump | `database/relational/universidade.sql` | `npm run db:relational:verify` e testes SQL | Dump preservado |
| Matrícula de sete caracteres, enums e `data_fom` | Schema e validação da API | `database/relational`, validadores das APIs | Matrícula longa e enum inválido devem falhar | Implementado; teste local |
| PostgreSQL hospedado na AWS | Conexão configurável e TLS | `apps/api-relational/.env.example` | `/health` e CRUD no endpoint RDS | Validação externa pendente |
| Parte 2: todos os 16 conceitos representados | Coleções e associações incorporadas | `database/nosql`, `docs/mongodb-modeling.md` | Tabela de mapeamento, seed e auditor | Implementado |
| CRUD usuário, estudante, curso e vínculo | `/api/nosql` | `apps/api-nosql/src` | `apps/api-nosql/test/integration.test.ts` | Implementado; integração local |
| Chaves, domínio e NOT NULL MongoDB | Validators, UNIQUE e schemas | `database/nosql/02-validators.js`, `03-indexes.js` | `05-validation-tests.js`; duplicatas e valores inválidos | Implementado; integração local |
| Integridade referencial MongoDB | Serviços e auditoria | `apps/api-nosql/src/services/entityService.ts`, `06-audit-references.js` | Referência inexistente, SET NULL, CASCADE e mudança de chave | Implementado; limites standalone documentados |
| Pesquisa e justificativa da modelagem | Decisões e exemplos JSON | `docs/mongodb-modeling.md` | Comparar incorporação, referência e fonte canônica | Documentado |
| MongoDB hospedado na AWS | Conexão configurável | `apps/api-nosql/.env.example` | `/health`, CRUD e auditoria na AWS | Validação externa pendente |
| Esquema estrela e database DW dedicado | Quatro dimensões e fato | `warehouse/schema.sql`, `docs/star-schema.md` | SELECT das tabelas e suas FKs | Implementado; teste SQL local |
| Atributos exigidos das dimensões | Chaves naturais, substitutas e atributos | `warehouse/schema.sql`, `load-dim_*.sql` | SELECT das dimensões após a carga | Implementado |
| Matrículas, média, aprovação ≥5 e reprovação <5 | Agregação com tratamento de NULL | `warehouse/load-fato_turma.sql` | `test/warehouse.test.mjs` | Implementado; teste SQL local |
| PostgreSQL, MongoDB e dados inseridos no CRUD | Extração das fontes operacionais | `etl/pipelines/stg_postgres.hpl`, `stg_mongo.hpl` | Conferir staging, linhagem e entidades analíticas correspondentes | Hop nativo e testes locais aprovados |
| CSV unidades, componentes, docentes e turmas 2020–2026 | Download, manifest e filtro explícito | `etl/scripts/download.mjs`, `stg_csv.hpl`, SQL de staging | Conferir ano, graduação e arquivos exigidos | Dez arquivos oficiais carregados |
| Pipelines Apache Hop | Extração e carga das tabelas | `etl/pipelines/*.hpl` | Executar com as três fontes configuradas | Duas execuções nativas aprovadas |
| Workflow e ordem de carga | Encadeamento das etapas | `etl/workflows/carga-completa.hwf` | Fato executa após dimensões; logs sem erros | Validado localmente no Hop |
| Carga com DW vazio e repetível | Reset administrativo e recarga | `warehouse/reset.sql`, SQL de carga | Carga completa e recarga sem duplicatas | DW vazio e checksum idêntico na recarga |
| RDS DW e usuário de integração próprio | Papel `ufs_etl` e grants necessários | `warehouse/etl-user.sql` | Conectar como `ufs_etl` e executar carga | Script disponível; validação AWS pendente |
| Deduplicação, grão e origem dos dados | Views e `dw.linhagem` | `warehouse/staging.sql`, `docs/star-schema.md` | `warehouse/validation.sql` | Validado nas três fontes |
| Interface das partes, selects e feedback | Dashboard e oito CRUDs | `apps/web/src` | Operações e health online/offline | Build, lint e testes locais |
| Instalação, configuração e apresentação | Comandos e roteiro reproduzíveis | `README.md`, `.env.example`, Compose, `docs/demo.md` | Executar sequência documentada | Documentado; ensaio final pendente |

Registros operacionais sem relação com uma dimensão ou turma não originam fatos artificiais. Preservação nas fontes/staging e materialização analítica são verificações distintas. Os [resultados](validacao.md) registram a execução nativa local do Hop; disponibilidade e ensaio na AWS continuam externos.

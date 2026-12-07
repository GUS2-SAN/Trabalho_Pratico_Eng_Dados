# Engenharia de Dados — UFS

## 1. Objetivo

Implementar as três partes do trabalho prático: CRUD PostgreSQL, modelagem e CRUD MongoDB e integração com Apache Hop. O enunciado define os requisitos; [universidade.sql](database/relational/universidade.sql) é a cópia do dump oficial, preservada integralmente.

## 2. Arquitetura

| Diretório | Responsabilidade |
| --- | --- |
| `apps/web` | Next.js, React e TypeScript; interface das três partes |
| `apps/api-relational` | Express, TypeScript e `pg`; SQL parametrizado, sem ORM |
| `apps/api-nosql` | Express, TypeScript e Mongoose |
| `database` | Schema oficial, validators, índices, seed e verificações |
| `warehouse` | Esquema estrela e SQL da carga |
| `etl` | Pipelines e workflow Apache Hop, configuração e preparo dos CSVs |
| `test`, `scripts` | Testes e comandos de operação |

Consulte o [relatório acadêmico e arquitetura](docs/arquitetura.md), a [matriz de requisitos](docs/requisitos.md) e o [guia de estudo](docs/guia-estudo.md). A [declaração de assistência de IA](docs/arquitetura.md#assistência-de-inteligência-artificial) distingue a assistência ocorrida da revisão que os integrantes ainda precisam realizar.

## 3. Parte 1 — PostgreSQL

CRUD de **usuário, professor, turma e leciona**, em `/api/relacional`. Leciona usa a chave composta turma/professor. As consultas enriquecidas e os selects de referências ajudam a demonstrar as FKs. Matrículas continuam limitadas a sete caracteres; enums, restrições e `data_fom` seguem o dump.

## 4. Parte 2 — MongoDB

CRUD de **usuário, estudante, curso e vínculo**, em `/api/nosql`. Todos os 16 conceitos oficiais estão representados; leciona e cursa ficam incorporados à turma. Usuários são a fonte canônica dos dados pessoais. Validators, índices e serviços garantem as restrições dentro dos limites documentados para standalone e transações. Veja [modelagem MongoDB](docs/mongodb-modeling.md).

## 5. Parte 3 — Integração

PostgreSQL, MongoDB e CSVs oficiais alimentam quatro dimensões e `dw.fato_turma`, em outro database. O grão é turma/professor; turmas CSV são filtradas entre 2020 e 2026. A carga usa notas disponíveis; métricas de notas ausentes nos CSVs permanecem nulas. Veja [esquema estrela](docs/star-schema.md) e [ETL](docs/etl.md).

## 6. Infraestrutura

O ambiente local usa PostgreSQL em `5432`, MongoDB em `27017` e PostgreSQL DW em `5433`, com volumes persistentes. A entrega acadêmica exige PostgreSQL/DW no AWS RDS e MongoDB na AWS: siga o [procedimento AWS](docs/aws.md) para conexões, permissões e certificados. As [evidências](docs/validacao.md) distinguem execuções locais de validação na AWS; resultados históricos precisam ser reavaliados após correções.

## 7. Instalação

Requer Node.js 22.17 ou superior, npm e Docker Compose para os bancos locais. Apache Hop é necessário para a apresentação da Parte 3.

```powershell
npm ci
Copy-Item .env.example .env
Copy-Item apps/api-relational/.env.example apps/api-relational/.env
Copy-Item apps/api-nosql/.env.example apps/api-nosql/.env
Copy-Item apps/web/.env.example apps/web/.env.local
docker compose -f docker-compose.dev.yml up -d
```

Se o PowerShell bloquear `npm.ps1`, use `npm.cmd` nos mesmos comandos.

## 8. Configuração

- A raiz `.env` configura scripts/ETL; cada API tem seu `.env`; o Next usa `.env.local`.
- No Compose, a conexão relacional é `postgresql://ufs:local-dev-only@localhost:5432/universidade`. Esses valores são exclusivos do desenvolvimento local.
- O Compose configura `ufs_etl` com a senha local `local-dev-only`. Na AWS, atribua uma senha privada com `\password ufs_etl`. `DW_ADMIN_USER`/`DW_ADMIN_PASSWORD` executam reset/criação; `DW_USER=ufs_etl` executa a carga.
- `CSV_DIR` aponta para os dez CSVs e seu manifest. Execute `npm run etl:download` para obtê-los do [portal oficial da UFS](https://dados.ufs.br/group/ensino).
- Configure projeto, ambiente e conexões Hop conforme [ETL](docs/etl.md). Credenciais ficam fora dos `.hpl` e `.hwf`.

## 9. Execução

O PostgreSQL local restaura o dump na primeira criação do volume. Para preparar o MongoDB e iniciar as aplicações:

```powershell
npm run db:nosql:reset
npm run dev
```

Abra `http://localhost:3000`. APIs: `3001` e `3002`, ambas com `GET /health`. `/dw` apresenta o roteiro; os resultados reais são consultados no PostgreSQL. Comandos de restauração: `db:relational:reset`, `db:nosql:reset`, `dw:reset`; eles apagam os dados do destino configurado e só devem ser executados em ambiente de ensaio autorizado. Verificações: `db:relational:verify`, `db:nosql:verify`, `dw:verify`.

## 10. Testes

```powershell
npm run build
npm run lint
npm run test
npm run test:integration
```

Os testes comuns cobrem contratos, validação, proxy da interface, SQL oficial e DW em PostgreSQL embarcado. A integração MongoDB usa processos temporários, standalone e replica set, podendo baixar o binário de teste. Os testes adicionais das APIs aceitam bancos de teste explicitamente configurados. Os [resultados registrados](docs/validacao.md) distinguem as verificações locais do ensaio AWS.

## 11. Demonstração

Siga [demo.md](docs/demo.md): operações nas duas fontes, efeito nos bancos, DW vazio, workflow [carga-completa.hwf](etl/workflows/carga-completa.hwf) e consultas finais. Use o [checklist](docs/checklist-avaliacao.md) antes da apresentação.

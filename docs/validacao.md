# Verificações da refatoração

| Verificação | Resultado |
| --- | --- |
| `npm install` | Dependências e lockfile sincronizados no workspace. |
| `npm run build` | Duas APIs TypeScript e aplicação Next.js compiladas. |
| `npm run lint` | TypeScript, ESLint, integridade do SQL oficial e geração Hop aprovados. |
| `npm run test` | 28 testes passaram; dois testes condicionais de bancos externos não são executados nesse comando. |
| `npm run test:integration` | CRUD relacional e DW embarcados; scripts Mongo reais, seed repetível, auditoria, CRUD standalone e replica set aprovados. |
| PostgreSQL TCP real 16.15 | Teste adicional da API passou com FK, UNIQUE, PK composta, CASCADE e SET NULL. |
| CSVs oficiais completos | Dez arquivos carregados: 93.448 fatos / 73.431 turmas; zero duplicatas, FKs quebradas, notas inventadas ou turmas CSV fora de 2020–2026. |
| Apache Hop nativo 2.20.0 | Duas execuções completas aprovadas, com códigos de saída 0; primeira carga com DW vazio e recarga idempotente. |

O teste comum não depende de conexões AWS. As integrações Mongo usam bancos temporários descartáveis, inclusive prova de rollback transacional após falha intermediária. O teste adicional PostgreSQL usa transação revertida ao final. Os CSVs foram verificados por hash e carregados num PostgreSQL embarcado antes do ensaio nativo do Hop.

## Resultado do workflow nativo

As duas execuções utilizaram PostgreSQL 16.15, MongoDB standalone com o seed oficial e os dez CSVs da UFS. O papel `ufs_etl` não era superuser e não podia criar bancos, papéis nem objetos no schema. As contagens abaixo e o checksum foram iguais nas duas execuções:

| Destino | Registros |
| --- | ---: |
| Staging | 103.797 |
| Dimensão departamento | 236 |
| Dimensão professor | 3.250 |
| Dimensão disciplina | 19.606 |
| Dimensão semestre | 29 |
| Fato turma | 93.475 |
| Linhagem | 103.357 |

Staging recebeu 103.420 registros CSV, 139 documentos MongoDB e 238 linhas PostgreSQL. A fato contém 93.448 participações docentes CSV e 27 operacionais; o espelho Mongo do dump foi deduplicado pela precedência PostgreSQL. O teste SQL também verifica fatos exclusivos do MongoDB.

Duplicatas no grão, FKs quebradas, métricas inconsistentes e turmas CSV fora de 2020–2026: **zero**. Checksum MD5 dos atributos analíticos, ordenados por turma/professor: `157c55d04ff15b8f46a9d61311be49dd`. A identificação técnica da linha da fato não participa do checksum. As execuções levaram aproximadamente 85 e 95 segundos neste ambiente.

As consultas foram ajustadas para materializar somente os atributos analíticos necessários e reutilizar a seleção de turmas, reduzindo arquivos temporários. O ensaio usou `work_mem=128MB` e limite de temporários de 200MB no PostgreSQL descartável; essa configuração de teste não foi aplicada à configuração AWS.

A estrutura legada `backend`, `backend_noSQL` e `front-end`, os scripts divergentes `codigo.sql`/`codigoNoSQL.txt`, o relatório antigo e o ZIP de pipelines foram descontinuados e removidos. A implementação ativa fica em `apps`; há um único lockfile raiz. Downloads de ferramentas e artefatos de compilação usados no ensaio são temporários, fora do código versionado.

AWS depende dos endpoints, credenciais e regras de rede do grupo. A aprovação local não comprova disponibilidade da infraestrutura da avaliação. O [checklist](checklist-avaliacao.md) e o [roteiro](demo.md) orientam esse ensaio final.

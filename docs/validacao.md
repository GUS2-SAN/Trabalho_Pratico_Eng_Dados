# Auditoria e validação final

## Integração AWS e ensaio de apresentação de 8 de dezembro de 2026

O ambiente foi preparado com PostgreSQL 18.3 no RDS, MongoDB 8.0.32 na EC2 e um DW separado no RDS. A fonte recebeu as 16 tabelas oficiais. No MongoDB foram instaladas 14 coleções de domínio, contadores, validators, índices e seed oficial. A coleção `teste` e o usuário `professor` foram preservados. TLS, replica set `ufs` e uma transação foram verificados, e o acesso direto à porta pública 27017 foi removido.

| Verificação | Resultado |
| --- | --- |
| Build, lint e testes da versão entregue | Build e lint concluídos. 107 testes aprovados, zero falhas e dois testes condicionais ignorados. 18 artefatos Hop sincronizados. |
| API PostgreSQL no RDS | Uma suíte de integração aprovada, com CRUD, chaves e cascatas. As transações de teste foram revertidas. |
| TLS e permissões na AWS | Os três destinos passaram em 7/12 na verificação de metadados. A prova JDBC nativa usou a CA RDS e rejeitou uma CA incorreta. A aplicação PostgreSQL pode gravar usuários e não pode ler suas senhas. |
| Primeira carga AWS | DW inicialmente vazio. Hop 2.20, três fontes, dez CSVs oficiais e saída zero em 220,8 s. Staging com 103.798 registros, incluindo um controle. Dimensões com 236 departamentos, 3.230 professores, 19.606 disciplinas e 29 semestres. Fato com 93.320 linhas e linhagem com 103.377. Cinco verificações de inconsistências zeradas. |
| Recarga AWS | A execução anterior parou na dimensão de professores. O timeout de leitura JDBC agora encerra uma conexão sem resposta. O INSERT revisado evita candidatos já presentes e preserva a proteção contra conflitos. As duas versões do INSERT foram executadas no RDS com rollback, sem diferenças nas contagens e checksums analíticos. |

O MongoDB deixou de iniciar na EC2 após o boot do laboratório por incompatibilidade da versão instalada com o kernel Linux. O AWS Academy retornou `UnauthorizedOperation` para operações EC2 com a política de cancelamento da sessão, mesmo após o STS identificar o perfil. A recuperação do serviço e a recarga final na AWS dependem de acesso a um laboratório ativo. A ocorrência do MongoDB está documentada nas [notas oficiais da versão](https://www.mongodb.com/docs/v8.0/release-notes/8.0/).

Relatórios privados em `.cache/aws-integration/`, incluindo `source-initialization.json`, `mongo-initialization.json`, `etl-validation.json`, `jdbc-network-probe.json`, `professor-insert-rollback.json` e os logs `project-*-completion.log`. Os resultados históricos locais abaixo foram obtidos antes da integração AWS.

Para o ensaio nesta estação, a interface de produção foi iniciada em `http://127.0.0.1:3100` com PostgreSQL 16.15 e MongoDB 7.0.24 em replica set. As duas APIs responderam ao health check pelo proxy Next. Os oito CRUDs passaram em 70 requisições HTTP pelo proxy de produção, com limpeza dos registros de teste. O Hop executou a primeira carga local em 145,9 s a partir do DW vazio, com as mesmas contagens da primeira carga AWS e cinco verificações de inconsistências zeradas. O roteiro e as evidências dessa cópia estão em `.cache/presentation/`.

A recarga local terminou em 191,1 s. As contagens e os checksums da fato e das quatro dimensões permaneceram iguais. A validação do DW terminou com código zero. Após a limpeza dos CRUDs, as contagens das oito entidades voltaram aos valores do seed oficial. Consulte `etl-validation.json`, `web-proxy-smoke.json`, `source-after-crud.json` e `verify-dw.log` nesse diretório.

## Reavaliação de 7 de dezembro de 2026

**Conclusão de aderência:** a implementação foi revalidada localmente, mas não é correto declarar todos os requisitos oficialmente cumpridos. PostgreSQL/MongoDB/DW na AWS e apresentação pelos integrantes continuam sem comprovação. Configuração preparada não equivale a hospedagem validada. A entrega do código foi autorizada em uma etapa posterior, com a mensagem de commit “correção de integração com Postgree e testes”.

O PDF foi relido integralmente, o dump foi comparado novamente com o arquivo oficial e as implementações foram revistas sem tratar o relatório anterior como prova suficiente. Foram encontrados e corrigidos defeitos adicionais:

| Achado confirmado | Correção e arquivos |
| --- | --- |
| PKs textuais vazias/ponto eram aceitas pelo banco e ficavam inacessíveis pelo caminho HTTP | GET/PUT/DELETE com query de PK, inclusive leciona composta; controllers/rotas das duas APIs e `apps/web/src/lib/entities.ts`. Regressões de CRUD/FKs preservam `""`, `"."` e `".."` sem alterar o schema. |
| ID manual de turma causava colisão na próxima inserção automática | `CrudRepository.ts` repete somente a geração em conflito da PK, sem sobrescrever a linha nem engolir UNIQUE da oferta. Ensaio TCP real: 12 inclusões concorrentes, três colisões contornadas, 12 IDs únicos. |
| String de salário inválida era convertida por JavaScript antes do SQL, inclusive underflow para zero | API e serializer mantêm o texto numérico até o PostgreSQL validar sintaxe/faixa; `entityValidator.ts`, `entities.ts` e regressões HTTP/SQL. |
| API Mongo aceitava ano zero no contrato YYYY-MM-DD | `validators/entity.ts` rejeita `0000-01-01`, incompatível com esse literal DATE PostgreSQL. O contrato não afirma que o schema SQL proíba datas BCE em outros formatos. |
| URL malformada e charset/encoding não suportados viravam erro 500 | Handlers das duas APIs agora retornam 400/415; `http-errors.test.ts` e contratos relacionais cobrem os erros, sem expor detalhes internos. |
| Exibição cortava qualquer texto iniciado por data e confundia arrays diferentes | Formatação de data somente em campos date; arrays exibidos como JSON, distinguindo null, string vazia e vírgulas; 26 testes web aprovados. |
| Nota BSON Decimal128 admitida pelo schema era perdida na ETL | `dw.numero` reconhece envelopes Extended JSON e expoentes. Regressão falhou antes da correção e passou depois, inclusive em PostgreSQL 16.15 real. A prova nativa com Decimal128 real integra o ensaio desta rodada. |
| Verificador isolado de CSV aceitava manifest sem SHA obrigatório | `verify-full-csv.mjs` passou a executar o mesmo preflight de manifest/layout/UTF-8/SHA256 do launcher antes da carga. |

O dump permanece byte a byte idêntico: SHA256 `947f086dfaaad1092831ad6fc677defd806e779631fa3bb4414bb7b333dfc9f6`. Nenhuma dependência, framework ou mudança de CSS foi introduzida. O único arquivo de produto adicionado nesta rodada é o teste HTTP NoSQL; os demais ajustes foram feitos nos arquivos existentes. A versão local tem 135 arquivos relevantes.

| Verificação executada nesta rodada | Resultado |
| --- | --- |
| Build final das duas APIs e Next.js | Código 0. |
| Lint final, SQL oficial e geração Hop | Código 0; 18 artefatos sincronizados. |
| `npm run test` final | 86 aprovados, zero falhas, dois condicionais ignorados: 13 Mongo, 7 relacional, 26 web e 40 raiz aprovados. |
| `npm run test:integration` final | Código 0; 36 testes SQL/DW e duas suítes Mongo reais, sem skips; seed repetido, transações, concorrência, cascatas e auditoria sem órfãos. |
| PostgreSQL TCP | Código 0, um teste aprovado sem skips; inclui query de PKs especiais, sequência e sintaxe/faixa de salário. Fixtures revertidos. |
| CSVs completos | Dez arquivos e hashes conferidos; 93.293 participações docentes / 73.348 publicações de graduação, sem duplicatas ou notas inventadas. |
| Primeira carga Hop nativa com DW vazio | Código 0; 93.320 fatos, 103.798 registros de staging incluindo um controle separado; quatro dimensões e linhagem preenchidas, cinco verificações de inconsistência zeradas. |
| Recarga e alteração de fontes no Hop | Três execuções com código 0: 236,0 / 184,9 / 206,1 segundos. Recarga com contagens e cinco checksums iguais; alterações CRUD e Decimal128 confirmados na terceira carga. |
| Oito CRUDs pelo proxy Next de produção | Código 0; 70 requisições reais aprovadas com o serializer da interface, PKs especiais, chave composta, FK vazia versus null, cascatas e arrays; limpeza dos registros próprios sem erros. Não houve teste interativo em navegador. |

A primeira carga repetiu o checksum analítico `dd8aec76c0b0c253e9becb94125686b1` e as contagens de base da rodada anterior. Uma nova falha controlada de conexão terminou com código 1 e Abortar carga: nenhuma dimensão/fato foi executada e o DW permaneceu vazio antes da execução válida. As evidências novas ficam em `.cache/recheck-2026-12-07/`, separadas do histórico abaixo.

A terceira carga terminou com 93.323 fatos, 103.809 registros de staging, 3.232 professores e 103.389 registros de linhagem, após 16 operações HTTP e quatro fixtures analíticos identificados. Departamento 236, disciplina 19.606 e semestre 29. Checksum da fato após alterações: `a88f76821780d03a9f14004ab0caa64f`. As três verificações de banco e o teste PostgreSQL TCP terminaram com código 0; duplicatas, FKs quebradas, métricas inconsistentes e CSV fora do período continuaram zero.

A turma adicional MongoDB 100003 preservou no staging nativo o envelope `{"$numberDecimal":"7.5"}` e a nota `1e-7`. Na fato: dois matriculados, média `3.7500000500000000`, um aprovado e um reprovado. Foram também conferidos zero campos de senha nos 30 usuários Mongo e 29 PostgreSQL extraídos. Os SQLs executados mantiveram os hashes registrados antes do ensaio.

Logs e relatórios atuais: `build-final.log`, `lint-final.log`, `test-final.log`, `integration-final.log`, `full-csv.json`, `postgres-tcp-report.json`, `relational-concurrency.json`, `hop-validation.json`, `final-source-projection.json` e `web-proxy-smoke.json`. O snapshot dos arquivos em `source-snapshot.json` permite identificar a versão local verificada. Os serviços QA foram encerrados e seis diretórios de runtimes/dados temporários removidos, conforme `cleanup.json`; as evidências permanecem.

O teste de tipos BSON utilizou um database experimental separado: Decimal128 foi aceito pelo validator e serializado como `{"$numberDecimal":"7.5"}`; o SQL antigo produziu NULL. Os probes foram removidos. Foi também confirmado que IDs/anos/períodos BSON Double são rejeitados pelos validators; Long válido é serializado como inteiro, sem necessidade de inventar normalização adicional de chaves.

Nesta rodada houve bloqueio de rede na primeira tentativa de baixar o binário MongoDB, resolvido com download público autorizado. O arquivo Hop foi verificado pelo SHA512 oficial antes da extração. Pressão transitória de disco durante testes concorrentes foi resolvida pelo encerramento/limpeza automática dos testes; não houve remoção de arquivos pessoais nem mudança nas fontes. Esses eventos de preparação não são contados como testes aprovados.

**Pendências obrigatórias:** comprovar os três bancos e as conexões na AWS autorizada; revisar as regras de IA, estudar e apresentar o projeto. Antes da publicação autorizada após a reavaliação de 7/12, o GitHub estava no commit `109ba280735403d8ac1e84c2bf83dac8e6b38ec4`. Esta entrega reúne o código corrigido e suas evidências documentadas. Os comandos de reprodução continuam na seção J e em [aws.md](aws.md).

Não há rubrica que permita garantir uma nota a partir dos testes. A estimativa técnica provisória permanece 9,5 para TP1/TP2/TP3, ponderada 9,5, condicionada aos requisitos externos; a ausência de hospedagem comprovada pode receber um desconto maior. Não se afirma 100% de conformidade nem ausência absoluta de defeitos.

## Histórico da rodada de 6 de dezembro de 2026

As seções A–J abaixo preservam as evidências e alterações daquela versão; seus números de testes não substituem os resultados da reavaliação acima.

Revisão de 6 de dezembro de 2026. As provas abaixo foram executadas em bancos locais de QA dedicados, sem dados compartilhados e sem provisionamento AWS. O enunciado e o dump oficial são as fontes dos requisitos; o pedido de auditoria orientou as verificações adicionais.

## A. Diagnóstico

A arquitetura ativa foi preservada: duas APIs Express, uma interface Next.js, PostgreSQL oficial sem ORM, 14 coleções MongoDB representando 16 conceitos e um DW separado com Apache Hop nativo. Não houve nova refatoração do zero, mudança visual ou adição de dependências.

Foram confirmados erros no significado de notas ausentes, na identificação de registros novos entre fontes e em colisões dos CSVs; coerções indevidas de IDs/CPF, tratamento de NUL/Unicode e probes Mongo também exigiram correção. A interface alterava arrays/strings vazios ao salvar outro campo e podia comunicar sucesso de uma recarga que falhou. Documentação anterior confundia algumas provas históricas com o estado atual.

O dump versionado continua byte a byte igual ao arquivo oficial fornecido: SHA256 `947f086dfaaad1092831ad6fc677defd806e779631fa3bb4414bb7b333dfc9f6`. Matrículas VARCHAR(7), CPF NUMERIC(13), MC DECIMAL(2), enums, FKs e `data_fom` foram preservados.

## B. Correções realizadas

| Área | Correção e verificação |
| --- | --- |
| TP1 | CPF segue arredondamento/precisão do NUMERIC oficial, sem exigir 11 dígitos; SQLSTATE 22021 retorna 422. CRUDs e chave composta leciona testados por HTTP, incluindo alteração da associação, UNIQUE/FKs, nulos, cascatas e erros 404. Comparação numérica adicional com 512 valores determinísticos sem divergência. |
| TP2 | IDs não aceitam booleanos/arrays por coerção; contadores suportam IDs negativos; comprimentos usam pontos de código Unicode. Probes removem somente documentos que inseriram. Seed mantém as 14 coleções, 22 associações leciona e 77 cursa, incluindo 19 notas nulas. |
| Integridade Mongo | Transações obrigatórias no perfil final; rollback, mudança de chaves, SET NULL, CASCADE, concorrência relevante e auditoria após CRUDs executados. Uma instância escritora da API é necessária; escritas externas não recebem garantia de FK. |
| Métricas | COUNT(nota) distingue ausência de informação de zero calculado. Cenários A–G, notas parciais, limite 5, turma vazia e total desconhecido testados nas fontes aplicáveis. |
| Fontes | Somente originais comprovados compartilham OP:id; novos IDs têm namespace da fonte. Exclusão de original PostgreSQL não ressuscita o espelho Mongo após extração completa. Conflitos são consultáveis em dw.v_conflitos_fontes. |
| CSVs | Manifest, SHA256, UTF-8 e layout conferidos antes da carga; recursos ambíguos no catálogo são recusados. Códigos reutilizados entre níveis exigem nome exclusivo de graduação. Publicações distintas não são descartadas por uma chave incompleta. |
| Hop | Artefatos regenerados a partir do SQL; 18/18 conferidos. Extrações Table Input/MongoDB Input/CSV Input, Table Output e SQL nativos; workflow sequencial aborta em falha. Nenhum shell substitui o Hop. |
| Interface | Arrays, strings vazias e null preservados; falha de atualização da lista distinguida de falha de gravação; indisponibilidade não aparece como zero; proxy valida modo/URL. CSS preservado. /dw informa explicitamente que é roteiro de consultas. |
| Material acadêmico | Pesquisa NoSQL comparativa com referências oficiais, relatório, matriz, guia de estudo, declaração de assistência de IA, roteiro e procedimento AWS atualizados. |

## C. Arquivos alterados

Comparação com o commit remoto `109ba280735403d8ac1e84c2bf83dac8e6b38ec4`, consultado somente para leitura. O histórico remoto foi preservado e esta auditoria não fez push.

Novos: `docs/aws.md` (procedimento e diagnóstico), `docs/guia-estudo.md` (estudo dos integrantes) e `apps/api-nosql/test/validation-scripts.test.ts` (proteção contra limpeza indevida dos probes).

| Grupo de arquivos modificados | Motivo |
| --- | --- |
| `packages/shared/index.js`, `index.d.ts` | Normalizador CPF compatível com o SQL, compartilhado pelas APIs. |
| `apps/api-relational/src/errors/errorHandler.ts`, `validators/entityValidator.ts`, `test/contracts.test.ts`, `test/relational.test.mjs` | Domínios, erros e provas HTTP/SQL dos quatro CRUDs. |
| `apps/api-nosql/.env.example`, `src/database/connection.ts`, `models/entities.ts`, `server.ts`, `services/entityService.ts`, `validators/entity.ts`, `test/integration.test.ts`, `test/validation.test.ts` | Validação, transações, IDs, integridade e testes documentais. |
| `database/nosql/04-seed.js`, `05-validation-tests.js`, `scripts/mongo-integration.mjs` | Contadores, probes seguros e verificação real de seed/CLI/auditoria. |
| `apps/web/src/app/api/proxy/[mode]/[...path]/route.ts`, `app/dw/page.tsx`, `components/EntityCrud.tsx`, `Shell.tsx`, `lib/api.ts`, `lib/entities.ts`, `test/entities.test.ts`, `test/proxy.test.ts` | Correções funcionais e regressões da interface. |
| `warehouse/staging.sql`, `load-fato_turma.sql`, `etl-user.sql`, `validation.sql`, `test/warehouse.test.mjs` | Identidade, precedência, graduação, métricas, privilégios e consultas. |
| `.env.example`, `etl/config/aws.example.json`, `etl/scripts/download.mjs`, `run-hop.mjs`, `generate-hop.mjs`, `test/hop.test.mjs` | TLS, pré-carga, downloads seguros e geração determinística. |
| `etl/pipelines/fato_turma.hpl`, `stg_postgres.hpl` | SQL de métricas e marca de extração completos sincronizados com o gerador. |
| `README.md`, `etl/README.md`, `docs/arquitetura.md`, `checklist-avaliacao.md`, `demo.md`, `etl.md`, `mongodb-modeling.md`, `requisitos.md`, `star-schema.md`, `validacao.md` | Instruções, fundamentação, evidências, limitações e transparência atualizadas. |

Nenhum arquivo de código/documentação foi removido nesta auditoria: a entrega contém 134 arquivos relevantes, com três novos e 48 modificados em relação à base. As estruturas legadas já haviam sido excluídas anteriormente. O dump, o lockfile e o CSS não foram alterados; não foram adicionados frameworks. Ferramentas de QA, binários, dados baixados e logs ficam ignorados pelo Git. Após o ensaio, os servidores QA foram encerrados e seis diretórios de runtimes/dados temporários removidos; as evidências foram preservadas com hashes inalterados em `cleanup.json`.

## D. Testes executados e resultados

| Comando/prova atual | Resultado real |
| --- | --- |
| `npm ci` | Código 0; 491 pacotes instalados a partir do lockfile. Houve aviso de depreciação do ESLint 9.39.5; nenhuma dependência foi atualizada silenciosamente. |
| `npm run build` | Código 0; duas APIs TypeScript e Next.js 16.2.9 compilados para produção. |
| `npm run lint` | Código 0; TypeScript, ESLint, hash oficial, sintaxe dos scripts e 18 artefatos Hop aprovados. |
| `npm run test` | 75 aprovados, zero falhas, 2 condicionais ignorados: 12 Mongo, 7 relacional, 20 web e 36 testes raiz aprovados. |
| `npm run test:integration` | Código 0; 32 testes PostgreSQL embarcado/DW e duas suítes Mongo reais aprovados, sem skips. Scripts, seed repetido, CLI, rejeição de standalone em required e auditoria final também aprovados. |
| PostgreSQL TCP real | Código 0; um teste aprovado, sem skips, com CRUD, UNIQUE, FK, CASCADE e SET NULL no schema oficial PostgreSQL 16.15; transação de teste revertida. |
| `npm run test:csv` | Código 0; dez arquivos completos, 93.293 participações docentes / 73.348 publicações de turma; zero duplicatas, FKs quebradas, notas inventadas ou períodos fora da faixa. |
| Apache Hop 2.20.0 | Três cargas com código 0; primeira vazia, segunda idempotente e terceira com alterações reais de CRUD confirmadas. Uma falha de conexão controlada teve código 1 e abortou corretamente. |
| `db:relational:verify`, `db:nosql:verify`, `dw:verify` | Códigos 0 contra os destinos QA reais após a terceira carga; auditoria Mongo final sem órfãos e validação DW aprovada. |
| Interface HTTP | Build, 20 testes e smoke HTTP de dashboards, oito CRUDs e /dw aprovados; modos indevidos retornam 404. Não houve QA interativo em navegador. |

Os dois testes condicionais do comando comum dependem de `TEST_DATABASE_URL` e `MONGO_TEST_URI`; a ausência dessas variáveis não equivale a teste externo aprovado. A suíte de integração inicia MongoDB standalone e replica set reais descartáveis. As asserções incluem mudanças de chaves, FK, índices/validators, concorrência, rollback e zero órfãos.

Falhas observadas e tratadas: os novos cenários de notas reproduziram cinco divergências semânticas antes da correção; a regressão CSV reproduziu zero fatos onde eram esperados cinco antes do ajuste de nível/identidade e passou depois. Uma tentativa Mongo anterior falhou ao iniciar por disco cheio, antes das asserções. Após `npm ci`, uma tentativa de integração foi impedida pelo download do binário MongoDB (EACCES de rede); a reexecução com `MONGOMS_SYSTEM_BINARY` apontando para o binário local 7.0.24 terminou com código 0. Essas tentativas não foram contabilizadas como testes aprovados.

Ambiente atual: Node.js 22.17.1, npm 10.9.2, PostgreSQL 16.15, MongoDB 7.0.24, Apache Hop 2.20.0 com plugin MongoDB e Java 26.0.1. A instrução portátil permanece Java 21 ou superior compatível com a distribuição. Dados de QA são separados das conexões da avaliação.

## E. ETL e arquivos completos

Os dez arquivos existentes foram lidos integralmente e conferidos contra o manifest/SHA256, sem substituição por fixtures:

| Arquivo | Linhas de dados |
| --- | ---: |
| departamentos.csv | 232 |
| disciplinas.csv | 20.125 |
| professores.csv | 1.810 |
| turmas-2020.csv | 11.217 |
| turmas-2021.csv | 11.406 |
| turmas-2022.csv | 10.673 |
| turmas-2023.csv | 10.829 |
| turmas-2024.csv | 11.955 |
| turmas-2025.csv | 12.278 |
| turmas-2026.csv | 12.895 |

Todos usam delimitador vírgula e UTF-8 válido; não foram encontradas linhas inteiramente idênticas. Datas preenchidas estão nos formatos ISO ou DD/MM/AAAA; valores vazios foram mantidos. Os períodos publicados incluem 0, 1, 2, 3 e 4: não se impôs um domínio artificial 1/2. O staging conserva todos os 103.420 registros CSV.

Dos 519 códigos duplicados de componentes, 479 ocorrem em graduação e outro nível, e 40 em dois níveis sem graduação. Das 2.804 linhas de turma com códigos G/outro nível, 2.573 nomes correspondem somente a G e 231 somente a outro nível; zero nomes ficaram ambíguos ou sem correspondência nesse conjunto. Não se exclui o código inteiro. Foram encontradas 20 colisões na antiga chave de turma, incluindo 17 publicações de graduação que seriam descartadas. O filtro e o fingerprint conservam 73.348 publicações de graduação, com 93.293 participações docentes esperadas e confirmadas na primeira carga Hop.

A primeira execução nativa atual começou com as quatro dimensões, fato, staging e linhagem vazias. Utilizou `ufs_etl` sem SUPERUSER, CREATEDB, CREATEROLE ou CREATE no schema. A segunda execução, sem reset e com fontes idênticas, manteve todas as contagens e os checksums da fato e das quatro dimensões, excluindo surrogate keys. As durações totais foram 225,3 e 202,1 segundos, incluindo inicialização/verificações. Resultado real das duas execuções:

| Estrutura | Primeira carga e recarga |
| --- | ---: |
| staging_raw | 103.798 |
| Dados acadêmicos em staging | 103.797 |
| Controle de extração completa PostgreSQL | 1 |
| dim_departamento | 236 |
| dim_professor | 3.230 |
| dim_disciplina | 19.606 |
| dim_semestre | 29 |
| fato_turma | 93.320 |
| linhagem | 103.377 |

Dados de staging: 103.420 CSV + 139 Mongo + 238 PostgreSQL; a marca de controle é informada separadamente e não gera fato/linhagem acadêmica. Fatos: 93.293 CSV + 27 operacionais PostgreSQL; os originais Mongo comuns são deduplicados. Duplicatas de grão, FKs quebradas, métricas inconsistentes, CSV fora de 2020–2026 e controle contado como dado: zero.

A projeção de senhas foi conferida no staging real após a terceira carga, consultando somente contagens: 30 usuários MongoDB e 29 PostgreSQL, com zero payloads contendo o campo `senha` em ambas as fontes. O relatório `password-exclusion.json` registra essa prova sem imprimir credenciais.

Os 93.293 fatos CSV mantêm média/aprovados/reprovados NULL. Entre os 27 operacionais, 10 não têm notas disponíveis; seis são turmas comprovadamente sem matrículas. Esses casos mantêm as métricas de notas indisponíveis. Checksum analítico da fato, ordenado por chaves naturais e excluindo surrogate keys: `dd8aec76c0b0c253e9becb94125686b1`.

O teste de falha real de conexão PostgreSQL terminou com código 1 e ação Abortar carga, sem executar dimensões/fato; todas as contagens permaneceram zero. A execução válida seguinte recuperou esse ambiente vazio. A garantia transacional vale por pipeline SQL; Table Outputs de extração usam commits em lotes. O workflow completo não é atômico.

A terceira carga ocorreu após 16 requisições HTTP reais bem-sucedidas nos CRUDs de teste. Três fixtures analíticos foram inseridos administrativamente no MongoDB de QA — um professor e duas turmas, conceitos sem CRUD público nessa API — para observar os efeitos dos CRUDs de usuário/estudante na integração. Esses fixtures não substituíram o seed nem os arquivos oficiais.

| Prova após alteração | Resultado confirmado no DW real |
| --- | --- |
| Mesmo ID novo de turma 28 nas duas fontes | `RELACIONAL:28` e `MONGODB:28` preservados separadamente, com zero e dois matriculados, respectivamente. |
| Mesma matrícula nova de professor | `RELACIONAL:QAHPG1` e `MONGODB:QAHPG1` preservadas, sem misturar nomes ou associações. |
| Usuário Mongo alterado pelo CRUD | Nome atualizado na dimensão do professor Mongo exclusivo. |
| Alteração de matrícula de estudante | Propagação às referências confirmada na fonte antes da extração. |
| Exclusão de estudante pelo CRUD | Matrícula incorporada removida; métricas recalculadas: dois matriculados, média 4, zero aprovados e um reprovado na turma Mongo 28. |
| Turma Mongo sem notas | Dois matriculados; média, aprovados e reprovados NULL. |
| Exclusão da turma original PostgreSQL 27 | Fato removido; cópia Mongo preservada no staging e conflito auditável, sem ressuscitar o fato. |
| Curso/estudante/vínculo criados pelo CRUD | Staging e linhagem presentes; nenhum fato artificial gerado só por esses registros. |

Terceira execução: código 0 em 144,1 segundos; staging 103.808, professor 3.232, fato 93.322 e linhagem 103.385. Departamento 236, disciplina 19.606 e semestre 29 permaneceram iguais. Checksum analítico da fato após as alterações: `f0f3ac90e9e43fe01fcdda8791fe5857`. O conteúdo mudou como esperado; duplicatas, FKs quebradas, métricas inconsistentes e CSV fora do período continuaram zero. Os três verificadores dos bancos terminaram com código 0. As consultas do grão confirmaram 73.348 publicações CSV / 93.293 participações docentes.

## F. AWS: preparado e comprovado

[aws.md](aws.md) fornece parâmetros, preparação dos dois databases, papéis, permissões, TLS/CA, MongoDB replica set, truststore Java, segurança de rede, comandos e diagnóstico. Templates contêm apenas variáveis/placeholders e credenciais públicas exclusivamente locais.

**Pendente:** comprovar PostgreSQL fonte, MongoDB e DW no ambiente AWS autorizado; TLS/autenticação, CRUD, leitura Hop, permissões e workflow na infraestrutura da avaliação. Não houve descoberta de segredos, criação de recursos, deploy ou teste em dados reais. MongoDB não foi confundido com DocumentDB; eventual Atlas AWS depende de confirmação da modalidade pelo professor.

## G. Aderência ao enunciado

A [matriz de requisitos](requisitos.md) relaciona cada requisito do PDF aos arquivos, método, resultado e estado. As oito entidades CRUD, as 16 tabelas/conceitos, as quatro dimensões, as métricas e os componentes Hop estão implementados e cobertos por verificações locais. A presença dos bancos na AWS e a apresentação do grupo são requisitos externos ainda sem comprovação. /dw é um roteiro; o professor deve consultar os resultados no PostgreSQL.

## H. Estimativa de avaliação

Estimativa provisória, sem rubrica de descontos fornecida pelo professor: TP1 **9,5**, TP2 **9,5**, TP3 **9,5**; ponderada `(2×9,5 + 4×9,5 + 4×9,5)/10 = 9,5`. Os defeitos técnicos identificados foram corrigidos e as provas locais, inclusive Hop nativo, concluídas; a estimativa permanece condicionada à infraestrutura exigida e ao domínio dos integrantes. A ausência de AWS comprovada pode receber desconto diferente do estimado. Não se garante nota 10 nem se antecipa a avaliação do professor.

## I. Pendências reais dos integrantes

- Fornecer e autorizar os endpoints/credenciais AWS, preparar a infraestrutura e reproduzir o ensaio nesse ambiente.
- Confirmar regras acadêmicas sobre IA e modalidade MongoDB/Atlas; revisar a declaração conforme o uso real.
- Estudar o código e executar os exemplos do [guia](guia-estudo.md); ensaiar a apresentação com [demo.md](demo.md) e o [checklist](demo.md#checklist-da-avaliação).

## J. Comandos finais

Primeira preparação local, em uma cópia sem configurações privadas existentes:

```powershell
npm ci
Copy-Item .env.example .env
Copy-Item apps/api-relational/.env.example apps/api-relational/.env
Copy-Item apps/api-nosql/.env.example apps/api-nosql/.env
Copy-Item apps/web/.env.example apps/web/.env.local
docker compose -f docker-compose.dev.yml up -d
npm run db:nosql:reset
npm run db:relational:verify
npm run db:nosql:verify
npm run dev
```

Use `npm.cmd` se a política do PowerShell bloquear `npm.ps1`. Não sobrescreva configurações privadas existentes. Docker restaura o dump/cria DW na primeira criação dos volumes. O Compose local usa standalone; a configuração final MongoDB está em [aws.md](aws.md).

Em outro terminal, após configurar `HOP_HOME`, instalar o plugin `hop-tech-mongodb` pelo Marketplace e preparar o projeto/ambiente privado conforme [etl/README.md](../etl/README.md):

```powershell
npm run build
npm run lint
npm run test
npm run test:integration
npm run etl:download
npm run test:csv
npm run etl:run -- --check
# Apenas no DW de ensaio autorizado; apaga os dados desse destino:
npm run dw:reset
npm run etl:run
npm run dw:verify
# Recarga com as mesmas fontes:
npm run etl:run
npm run dw:verify
# Interface gráfica, opcional: abrir o workflow pelo projeto configurado:
& "$env:HOP_HOME/hop-gui.bat"
```

Para alterações nas fontes, use os CRUDs e as consultas do roteiro antes de nova carga. Na AWS use o procedimento administrativo e as contas separadas de [aws.md](aws.md), sem aplicar o reset local a um destino compartilhado.

## Evidências locais e histórico

Logs e relatórios desta auditoria ficam em `.cache/audit/`, ignorados pelo Git: `npm-ci.log`, `build.log`, `lint.log`, `test.log`, `integration.log`, `csv-test.log`, `hop-validation.json`, `hop-run-{1,2,3}.log`, `failure-test.json`, `postgres-tcp-test.log`, `verify-*.log`, perfis CSV e regressões. `.cache/full-csv-verification.json` registra a verificação isolada dos CSVs. Os documentos resumem essas provas sem incluir credenciais ou binários no repositório. As fontes QA foram encerradas e seus runtimes/dados temporários removidos; logs e relatórios permanecem disponíveis. Para repetir, instale o Hop e configure os bancos conforme as instruções.

A versão anterior registrava 28 testes comuns aprovados/2 ignorados e duas execuções Hop com 93.475 fatos, 3.250 professores e checksum `157c55d04ff15b8f46a9d61311be49dd`. São resultados históricos de outra versão, com as limitações corrigidas nesta auditoria; não comprovam a implementação atual. A mudança das contagens é esperada após corrigir classificação de nível, preservar publicações CSV distintas e distinguir notas indisponíveis de zero.

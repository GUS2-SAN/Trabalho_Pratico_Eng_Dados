# Relatório acadêmico e arquitetura

## Introdução e objetivos

O trabalho prático de Engenharia de Dados da UFS reúne manipulação de dados relacionais, representação documental e integração analítica. O domínio universitário permite observar a mesma informação sob restrições e formas de consulta diferentes. PostgreSQL e MongoDB são exigidos pelo enunciado; o Apache Hop executa a integração para um esquema estrela.

Os objetivos são implementar os oito CRUDs solicitados, preservar o significado e as restrições do modelo oficial, justificar o mapeamento documental e demonstrar uma carga reproduzível das três fontes. A execução na AWS e a apresentação dos efeitos diretamente nos bancos fazem parte da avaliação e precisam de comprovação própria.

## Metodologia

A referência é o enunciado do professor André Britto de Carvalho e o [dump oficial](../database/relational/universidade.sql). A validação compara schema, serviços, interface e testes; não toma a documentação como prova de funcionamento. Testes de contrato isolam erros HTTP e serialização; integrações com bancos descartáveis verificam restrições, transações e regras da carga. O ensaio nativo do Hop usa os arquivos completos disponíveis e compara a carga com a recarga. Resultados, versões, falhas e limitações devem ser registrados em [validacao.md](validacao.md) a cada revisão relevante.

## Arquitetura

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

A interface usa `/relacional`, `/nosql` e `/dw`. Cada CRUD oferece consulta individual, inclusão, edição, exclusão confirmada, busca e atualização da listagem. As FKs usam selects; ano/semestre é selecionado como par. Dashboards consultam `/stats`; online/offline vem de `/health`. `/dw` é um roteiro: resultados e conectividade do DW são verificados no cliente PostgreSQL, sem simulação de números ou de conexão na interface. Os endereços `RELATIONAL_API_URL` e `NOSQL_API_URL` pertencem apenas ao servidor Next. Tipos gerados, incluindo `next-env.d.ts`, são recriados por `next dev`, `next build` ou pelo `next typegen` executado no lint e não são versionados.

Nos formulários, arrays aceitam JSON, permitindo distinguir `null`, `[]`, textos vazios e valores com vírgulas. Valores existentes sem alteração são preservados. Falha da primeira consulta mostra quantidade indisponível; uma coleção consultada com sucesso e vazia mostra zero. Se uma gravação for confirmada, mas a leitura seguinte falhar, a mensagem distingue esses resultados para evitar repetir uma inclusão já concluída.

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

Chaves textuais válidas como `""`, `"."` e `".."` usam GET/PUT/DELETE na coleção com os nomes reais das PKs na query, pois não podem ser representadas fielmente como segmentos de URL. Exemplos: `/professores?mat_professor=` e `/leciona?id_turma=28&mat_professor=`; numa chave composta, todas as partes são obrigatórias. Sem query de PK, GET continua listando. A interface distingue uma FK vazia de null. URL malformada retorna 400, codificação de corpo não suportada 415 e valores inválidos 422. O salário textual chega ao PostgreSQL sem conversão antecipada para zero; a geração automática de turma contorna IDs já ocupados sem sobrescrever registros nem ocultar outras violações UNIQUE.

No relacional, professor retorna `nome` e `nome_departamento`; turma retorna `nome_disciplina`; leciona retorna disciplina, professor, número e período. `/departamentos`, `/disciplinas` e `/semestres` são lookups de leitura. CPF segue NUMERIC(13), retorna texto e não exige onze dígitos; matrícula aceita até sete caracteres. O banco garante PK/UNIQUE/FK e cascatas; erros HTTP são traduzidos sem expor consultas ou conexões.

Cada aplicação pode ser executada separadamente com `npm run dev -w @ufs/web`, `@ufs/api-relational` ou `@ufs/api-nosql`; build, lint e test aceitam o mesmo seletor de workspace. A API relacional usa `DATABASE_URL` ou `PGHOST`/`PGPORT`/`PGDATABASE`/`PGUSER`/`PGPASSWORD`; RDS pode usar `PGSSL=true` e `PGSSL_CA`, com verificação TLS. A API Mongo usa `MONGO_URI` e `MONGO_TRANSACTIONS`, conforme a modelagem documental.

Os testes de contrato não precisam de bancos externos. `TEST_DATABASE_URL` habilita a integração PostgreSQL com rollback; sequências podem avançar apesar do rollback. `MONGO_TEST_URI` habilita a integração Mongo, que cria e remove um database `ufs_integration_*`. Sem essas variáveis, essas duas integrações são explicitamente ignoradas no teste comum; `npm run test:integration` usa bancos descartáveis. MongoDB real deve ser hospedado na AWS; Amazon DocumentDB não é assumido como substituto compatível.

## Integração

`database/` prepara as fontes; `warehouse/` define estrutura, carga e verificação; `etl/` contém os artefatos Apache Hop legíveis e versionados. A ordem é staging → departamento → professor/disciplina/semestre → fato. O DW usa usuário de carga próprio e database separado. Consulte [star-schema.md](star-schema.md) e [etl.md](etl.md) para grão, precedência, normalização e limites das fontes.

## Ambientes

Docker Compose fornece os três bancos locais. APIs e scripts recebem configuração por variáveis de ambiente; a mesma aplicação pode apontar para AWS. Segredos ficam nos arquivos locais ignorados ou no ambiente de implantação. Em MongoDB standalone, a fila de escrita protege uma única instância da API; atomicidade entre documentos exige replica set ou mongos. As restrições declarativas do PostgreSQL continuam sob responsabilidade do banco.

O sistema acadêmico não implementa autenticação de usuários. As APIs e o proxy permitem alterar os dados; CORS não impede chamadas de terceiros fora do navegador. A demonstração deve usar acesso de rede restrito aos integrantes e avaliador. Não exponha os CRUDs diretamente à internet; configure as regras de rede do ambiente conforme o [procedimento AWS](aws.md).

## Modelagens, operações e efeitos

| Etapa | Decisão e efeito observável | Fundamentação e reprodução |
| --- | --- | --- |
| Relacional | SQL parametrizado e restrições oficiais; uma alteração de chave propaga as FKs conforme o dump | [Fonte relacional](../database/relational/README.md), contratos acima e testes da API |
| Documental | Usuário canônico referenciado; turma incorpora professores e matrículas; validators e índices complementam serviços | [Pesquisa e modelagem NoSQL](mongodb-modeling.md), com os 16 conceitos mapeados |
| Dimensional | Quatro dimensões e fato no grão turma/professor; métricas ausentes permanecem indisponíveis | [Esquema estrela](star-schema.md) e consultas que respeitam o grão |
| Integração | Extração das três fontes, normalização, precedência, linhagem e recarga | [Estratégia ETL](etl.md) e [execução Apache Hop](../etl/README.md) |

O [roteiro de demonstração](demo.md) define exemplos identificados e consultas aos bancos antes/depois de cada método. Esses dados são exemplos de teste inseridos durante o ensaio; não substituem silenciosamente o dump ou os CSVs oficiais.

## Resultados e limitações

As evidências executadas ficam em [validacao.md](validacao.md), e a [matriz](requisitos.md) relaciona requisito, implementação e comprovação. Contagens de uma versão anterior não constituem automaticamente resultados da versão corrigida. O relatório de validação deve distinguir testes aprovados, falhas, testes ignorados e execução externa pendente.

As principais limitações são a validação AWS dependente do ambiente autorizado, as garantias reduzidas do MongoDB standalone e a falta de notas nos CSVs públicos. A resolução de conflitos entre fontes segue a política explícita da ETL; não presume qual alteração independente seria a mais recente. Turmas com vários docentes repetem métricas no grão professor/turma, exigindo deduplicação nas consultas de totais por turma.

## Conclusão

A arquitetura permite estudar o caminho entre uma operação CRUD, suas restrições e a representação analítica resultante, com SQL e regras de transformação visíveis. A qualidade da entrega depende das verificações registradas, da execução na infraestrutura exigida e do domínio do código pelos integrantes. Este documento não garante nota nem comprova uma apresentação que ainda não ocorreu.

## Assistência de inteligência artificial

O projeto recebeu assistência de IA na análise, refatoração, produção e revisão de código, testes e documentação. Essa declaração registra a assistência ocorrida; não atribui aos integrantes atividades manuais ou revisão integral que não tenham sido confirmadas por eles. Não se afirma autoria exclusiva humana.

Antes da entrega, os integrantes precisam verificar as regras da disciplina sobre IA, revisar as alterações, reproduzir os testes e a carga, compreender as decisões e assumir responsabilidade pelo material apresentado. O [guia de estudo](guia-estudo.md) apoia essa revisão; não substitui a leitura do código nem comprova que ela já foi realizada. Históricos e instruções legítimos de desenvolvimento devem ser preservados.

## Referências e material de consulta

- Carvalho, André Britto de. **Trabalho Prático de Engenharia de Dados**. Enunciado fornecido na disciplina da UFS; fonte dos requisitos acadêmicos.
- [Script universidade fornecido pelo professor](../database/relational/universidade.sql): modelo e dados relacionais oficiais.
- [Pesquisa e referências NoSQL](mongodb-modeling.md): fundamentos e fontes da modelagem documental.
- [Esquema estrela](star-schema.md), [ETL](etl.md) e [validações](validacao.md): decisões e evidências desta implementação.

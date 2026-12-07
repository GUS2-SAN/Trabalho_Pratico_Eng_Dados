# Modelagem documental — Parte 2

O modelo oficial `universidade` é a referência dos conceitos e das restrições. PostgreSQL continua com o schema original, inclusive `data_fom` e o domínio de matrícula com sete caracteres. MongoDB é uma segunda implementação do domínio acadêmico, adequada à leitura da oferta de uma turma e de suas associações em um documento. Não substitui o banco relacional da Parte 1.

## Pesquisa comparativa sobre modelos NoSQL

O enunciado exige MongoDB hospedado na AWS para a Parte 2. A comparação abaixo fundamenta o estudo dos modelos e as decisões de mapeamento; não apresenta outro SGBD como substituto autorizado dessa exigência.

**Chave-valor.** O acesso parte de uma chave que identifica um valor. Redis é um exemplo: oferece strings, hashes, conjuntos e outras estruturas, além de recursos adicionais de consulta. Um hash pode representar atributos de um usuário sob uma chave como `usuario:123`. Essa organização favorece consultas por chave e contadores. Para o trabalho, manter relacionamentos, consultas por vários atributos e regras entre entidades exigiria estruturas e sincronização adicionais na aplicação. É uma alternativa útil para cache ou contadores de um sistema universitário, mas isso não atende à exigência de implementar o modelo no MongoDB. [Redis: tipos de dados](https://redis.io/docs/latest/develop/data-types/).

**Documental.** MongoDB organiza documentos BSON em coleções. Um documento pode conter objetos, arrays e referências a outros documentos. O esquema é flexível, mas pode ser restringido por validação. Dados consultados juntos podem ser incorporados; entidades compartilhadas podem permanecer separadas e referenciadas. Isso permite representar a turma com suas associações, preservando a identidade de usuários e professores. A flexibilidade exige decisões explícitas sobre redundância e integridade: ela não elimina a necessidade de modelagem. [MongoDB: modelagem de dados](https://www.mongodb.com/docs/manual/data-modeling/).

**Grafos.** Neo4j representa entidades como nós e conexões como relacionamentos direcionados, com tipos e propriedades. No domínio universitário, seria possível representar estudante, disciplina e professor como nós, com relações de matrícula, pré-requisito e docência. Esse modelo favorece perguntas sobre caminhos e conexões, por exemplo, cadeias de pré-requisitos. A prioridade deste trabalho é o CRUD e a integração das turmas; MongoDB é obrigatório. Adotar também um banco de grafos acrescentaria outra infraestrutura e outro modelo de consulta sem cumprir um requisito adicional. [Neo4j: conceitos do modelo de grafos](https://neo4j.com/docs/getting-started/graph-database/).

**Famílias de colunas.** Apache Cassandra é um exemplo de banco conhecido como wide-column. Seus dados são apresentados por CQL em tabelas, linhas e colunas, organizados por chaves de partição e de ordenação. A modelagem parte das consultas previstas e pode repetir dados em tabelas para atender a diferentes acessos. Essa organização é apropriada a grandes volumes distribuídos e acessos planejados por partição. Para o CRUD universitário deste trabalho, manter várias representações sincronizadas acrescentaria trabalho sem uma necessidade demonstrada. Não se deve confundir esse modelo com o armazenamento colunar de um DW analítico. [Cassandra: modelagem orientada às consultas](https://cassandra.apache.org/doc/latest/cassandra/developing/data-modeling/intro.html).

| Modelo | Acesso que favorece | Aplicação possível no domínio | Decisão deste trabalho |
| --- | --- | --- | --- |
| Chave-valor | Recuperação por chave e operações sobre estruturas | Cache de usuário ou contador | Não é a implementação exigida |
| Documental | Leitura e alteração de agregados | Turma e suas associações | MongoDB obrigatório; modelo implementado |
| Grafos | Navegação entre relacionamentos | Pré-requisitos e redes de orientação | Potencial de estudo; fora da implementação solicitada |
| Famílias de colunas | Consultas planejadas por partição | Histórico acadêmico em escala distribuída | Complexidade sem necessidade demonstrada neste escopo |

MongoDB atende à representação das entidades e permite manipular os agregados com a stack do projeto. Validators e índices restringem os documentos; transações multi-documento permitem alterar referências de forma atômica quando o servidor oferece suporte. O Apache Hop possui o componente nativo MongoDB Input, utilizado na extração documental deste projeto. Essas características justificam como cumprir a exigência do enunciado; não significam que MongoDB seja universalmente superior aos demais modelos. [MongoDB: transações](https://www.mongodb.com/docs/manual/core/transactions/), [Apache Hop: MongoDB Input](https://hop.apache.org/manual/latest/pipeline/transforms/mongodbinput.html).

## Fonte canônica, incorporação e referências

`usuarios` é a fonte única dos atributos pessoais. Estudantes e professores guardam somente a referência `cpf`: uma pessoa pode ter os dois papéis sem que nome, login ou senha precisem ser sincronizados. Esses documentos possuem identidades e ciclos de vida próprios; apagar o usuário não deve apagar a carreira ou o histórico acadêmico.

Uma turma incorpora `professores[]` (associação leciona) e `matriculas[]` (associação cursa, contendo matrícula e nota). Cada associação existe somente no contexto de uma turma. A leitura para a ETL obtém professores e notas com uma única leitura do documento. O nome do professor e os atributos da disciplina continuam canônicos nas respectivas coleções; incorporar uma referência não significa copiar atributos.

As demais entidades têm identidade própria, compartilhamento entre documentos ou ciclo de vida independente. Alocações permanecem separadas para garantir com índice composto a exclusividade global de horário e sala. Planos permanecem separados porque sua chave `(mat_estudante, ano)` é global e independe do projeto. O resultado são 14 coleções de domínio para 16 conceitos, além de `counters` para os dois identificadores sequenciais expostos pelo CRUD.

Não se incorporam arrays ilimitados de vínculos ao estudante: vínculos podem ser consultados e alterados independentemente. Para o tamanho acadêmico das turmas, os arrays de associações são pequenos. O limite de documento de 16 MiB exige reavaliar essa decisão se a aplicação passar a representar turmas com milhões de inscrições.

As cardinalidades orientam o mapeamento:

- **0..1 por papel:** a referência CPF de professor ou estudante é UNIQUE e nullable. Cada papel referencia no máximo um usuário, e um usuário pode ter os dois papéis. A referência preserva uma única cópia dos dados pessoais.
- **1:N:** um departamento pode reunir vários professores. Cada professor guarda a referência ao departamento, que possui identidade e ciclo de vida independentes. Vínculos também permanecem documentos próprios, referenciando estudante e curso.
- **N:N:** uma turma pode ter vários professores, e um professor pode lecionar em várias turmas. `turmas.professores[]` incorpora as referências da associação `leciona`. Estudantes podem cursar várias turmas; `turmas.matriculas[]` representa `cursa`, incluindo a nota que pertence àquela matrícula naquela turma.

Embedding é usado para as associações dependentes da turma; referencing é usado para os dados compartilhados. A nota não é copiada para o cadastro geral do estudante, e o nome do professor não é repetido no array da turma. Assim, a incorporação reduz leituras sem criar cópias independentes dos mesmos atributos pessoais.

| Tabela oficial | Representação MongoDB | Chave / justificativa |
| --- | --- | --- |
| usuario | `usuarios` | `cpf` UNIQUE; fonte canônica pessoal |
| professor | `professores` | `mat_professor` UNIQUE; referência a usuário e departamento |
| departamento | `departamentos` | `cod_depto` UNIQUE; referência ao chefe |
| curso | `cursos` | `idcurso` UNIQUE e chave alternativa composta |
| estudante | `estudantes` | `mat_estudante` UNIQUE; referência ao usuário |
| vinculo | `vinculos` | `idvinculo` UNIQUE; estudante/curso referenciados |
| projeto | `projetos` | `id_projeto` UNIQUE |
| plano | `planos` | `(mat_estudante, ano)` UNIQUE; referências a projeto/professor |
| disciplina | `disciplinas` | `cod_disc` UNIQUE; pré-requisito e departamento referenciados |
| semestre | `semestres` | `(ano, semestre)` UNIQUE; preserva `data_fom` |
| sala | `salas` | `id_sala` UNIQUE |
| horario | `horarios` | `id_horario` UNIQUE |
| turma | `turmas` | `id_turma` UNIQUE; disciplina e semestre referenciados |
| leciona | `turmas.professores[]` | matrícula única por array / turma |
| alocacao | `alocacoes` | `(id_turma,id_horario)` UNIQUE e `(id_horario,id_sala)` UNIQUE |
| cursa | `turmas.matriculas[]` | matrícula única dentro de cada turma; nota nullable |

Exemplo de documento de turma; os CPFs e dados pessoais não são duplicados:

```json
{
  "id_turma": 5,
  "cod_disc": "COMP0199",
  "numero": 1,
  "ano": 2017,
  "semestre": 2,
  "professores": ["P200"],
  "matriculas": [
    { "mat_estudante": "E104", "nota": 8.7 },
    { "mat_estudante": "E109", "nota": null }
  ]
}
```

```json
{
  "mat_estudante": "E104",
  "cpf": "22222222204",
  "mc": 0,
  "ano_ingresso": 2021
}
```

## Chaves, NOT NULL e domínios

MongoDB gera `_id`, usado apenas internamente; índices UNIQUE garantem as chaves naturais expostas pela API. Nos documentos compostos, os índices garantem as chaves compostas oficiais. Os índices de `login`, `cpf` de estudante/professor, chave alternativa de curso, chave alternativa de turma e horário/sala são **parciais**: excluem combinações contendo null, reproduzindo a semântica de UNIQUE do PostgreSQL. `sparse` não teria a mesma semântica quando o campo existe com null.

Todos os campos NOT NULL explícitos ou implícitos pelas PKs usam `required` e tipos não nulos no `$jsonSchema`. Campos opcionais aceitam null. Os seis enums oficiais aparecem nos validators: `tipo_formacao`, `tipo_jornada`, `tipo_grau`, `tipo_turno`, `tipo_nivel`, `status_estudante`. A API também valida enums, tipos, limites de texto, datas e campos desconhecidos antes de enviar a escrita; Mongoose fornece uma segunda validação de domínio.

CPFs são strings numéricas **canônicas**, compatíveis com a precisão e o arredondamento de `NUMERIC(13)`. O normalizador compartilhado das duas APIs aceita zeros iniciais, sinal positivo, frações e expoentes: `000123` vira `123`, `1.5` vira `2` e `-1.5` vira `-2`. A precisão de treze dígitos é conferida após essa normalização. A API trabalha com valores numéricos finitos do contrato JSON e rejeita NaN e infinito, inclusive quando representados por texto. Não se inventa exigência de onze dígitos nem verificação de dígito verificador.

Matrículas possuem no máximo sete caracteres Unicode; os limites de texto da API contam caracteres, sem tratar um caractere suplementar como duas posições UTF-16. A API recusa o caractere nulo, acompanhando a entrada de texto PostgreSQL; isso não é apresentado como uma limitação nativa das strings BSON gravadas por outros clientes. Os arrays de e-mail e telefone preservam array vazio, elementos vazios, vírgulas e elementos null. `mc` reproduz `DECIMAL(2)`, com arredondamento para inteiro e precisão de dois dígitos; valores fora de zero a dez são aceitos quando cabem no tipo oficial. Notas não têm CHECK no dump e não recebem limite artificial. Créditos respeitam `1 <= creditos < 12`; orçamento, quando não nulo, deve ser maior que zero.

Datas recebidas pela API usam `YYYY-MM-DD`, com anos de 0001 a 9999; `0000-01-01` é recusada porque esse literal não é uma data PostgreSQL válida. Esse contrato de apresentação não afirma que o tipo DATE do banco proíba datas antes da era comum. Matrículas vazias continuam válidas. Para consultar, editar ou excluir chaves `''`, `'.'` ou `'..'`, que não podem ser transportadas com segurança como segmento de caminho, a API também aceita o nome da chave na query: `GET`, `PUT` e `DELETE /api/nosql/estudantes?mat_estudante=`. Sem essa query, o GET da coleção continua sendo a listagem. As rotas habituais `/:id` permanecem disponíveis.

`professores[]` usa `uniqueItems`; `matriculas[]` usa uma expressão que compara o tamanho do array ao conjunto das matrículas. Um índice UNIQUE multikey, sozinho, não impediria duas inscrições da mesma pessoa dentro do mesmo documento. A opção está fundamentada na [documentação de índices e validação do MongoDB](https://www.mongodb.com/docs/manual/tutorial/unique-indexes-schema-validation/) e na [semântica de índices parciais](https://www.mongodb.com/docs/manual/core/index-partial/).

## Integridade referencial e efeitos das alterações

MongoDB não possui FK declarativa entre coleções. `$jsonSchema` não consulta outra coleção. Portanto, validators e índices garantem tipos e unicidade; os serviços da API verificam a existência das referências antes da escrita. As únicas entidades com endpoints de mutação são as quatro exigidas: usuário, estudante, curso e vínculo. As demais coleções são inicializadas e lidas pela ETL; não existe uma falsa promessa de FK nativa para inserções administrativas arbitrárias.

| Operação exposta | Efeito implementado |
| --- | --- |
| Criar/alterar estudante com CPF | Exige usuário existente ou null |
| Criar/alterar vínculo | Exige estudante e curso existentes quando informados |
| Excluir usuário | CPF de estudante e professor passa a null |
| Alterar CPF de usuário | Propaga CPF para estudantes e professores |
| Excluir curso | Curso dos vínculos passa a null |
| Alterar chave do curso | Propaga a chave para os vínculos |
| Excluir estudante | Vínculos passam a null; cursa é removido dos arrays de turma |
| Alterar matrícula do estudante | Propaga para vínculos, cursa e planos |
| Excluir vínculo | Remove somente o relacionamento |

A FK `plano.mat_estudante` tem `ON DELETE SET NULL`, mas a coluna pertence à PK e por isso é NOT NULL. No PostgreSQL oficial, excluir estudante que possui plano falha. A API MongoDB também recusa essa operação com 409, em vez de apagar o plano silenciosamente ou produzir um plano sem chave. O dump não declara FKs para alocação: não inventamos essas FKs na representação documental.

`06-audit-references.js` verifica referências e órfãos das demais coleções, incluindo associações incorporadas. Esse auditor deve ser executado após manutenção administrativa e antes da demonstração. Alterações administrativas em professor/departamento/projeto/disciplina/semestre devem aplicar as ações do SQL oficial; esses conceitos não possuem CRUD público nesta Parte 2.

## Transações e ambiente standalone

Com `MONGO_TRANSACTIONS=auto`, o startup usa `hello` para detectar replica set ou mongos e habilitar transações multi-documento. Atualização de chave e propagação de referências, assim como exclusão e SET NULL/CASCADE, são concluídas na mesma transação. Uma falha intermediária aborta as alterações dessa transação. A disponibilidade de transações depende da topologia; standalone não oferece esse recurso. [MongoDB: condições de uso das transações](https://www.mongodb.com/docs/manual/core/transactions-production-consideration/).

O perfil final da avaliação deve usar um servidor com suporte a transações e a configuração abaixo no ambiente da API. A URI é fornecida pelo grupo, com as opções de autenticação e TLS do servidor autorizado.

```env
MONGO_TRANSACTIONS=required
```

`required` recusa a inicialização sem suporte a transações. Para desenvolvimento com standalone, o `.env.example` mantém `auto`; `off` desliga explicitamente as transações. Qualquer outro valor é erro de configuração, evitando que um erro de digitação desabilite a garantia pretendida.

Em **todos os modos**, esta implementação exige uma única instância escritora da API para a garantia de integridade dos serviços. A fila é local ao processo e serializa verificações e mutações. Uma segunda instância não compartilha essa fila: somente abrir transações não converte a leitura de uma referência em uma FK nem impede toda corrida entre processos. Não há bloqueio distribuído implementado. Escritas administrativas também podem criar referências inválidas; devem ser controladas e seguidas pelo auditor. Essas limitações não são eliminadas pela configuração `required`.

No standalone, a fila não oferece rollback multi-documento: uma interrupção ou falha entre duas escritas pode deixar uma operação parcialmente aplicada. A precedência de verificações e índices reduz alterações parciais; após falha, execute o auditor e corrija a referência ou restaure um backup autorizado. Repetir uma operação não deve ser descrito como recuperação garantida. Esse modo permite desenvolvimento local, mas o perfil final deve exigir as transações e manter a restrição de uma instância escritora.

## Seed, testes e uso pela Parte 3

`export-seed.py` converte apenas as instruções conhecidas do arquivo oficial, sem modificar o SQL. O JSON resultante inclui SHA256 de origem; `04-seed.js` faz UPSERT por chave natural e restaura datas BSON. Não cria alunos, salas ou notas fictícias. Coleções vazias continuam com esquema e índices.

`05-validation-tests.js` tenta inserir curso sem nome, enum inválido, matrícula longa, chave duplicada e inscrição duplicada no mesmo documento, exigindo rejeição do banco. Cada probe usa um identificador novo; a limpeza remove somente uma inserção efetivamente realizada pelo próprio teste, sem apagar documentos preexistentes após colisão.

`apps/api-nosql/test/integration.test.ts`, com `MONGO_TEST_URI`, cobre os quatro CRUDs, referências inexistentes, UNIQUE com nulls, SET NULL, alteração das chaves de usuário/curso/estudante, propagação para plano e cursa, conflito de exclusão com plano, concorrência entre criação de estudante e exclusão de usuário na mesma API e rollback intermediário. O runner `scripts/mongo-integration.mjs` executa a suíte em standalone e replica set, além de verificar a rejeição de standalone pelo perfil `required`, os scripts de restrições e o seed repetido. Os bancos desses testes são temporários e removidos ao final. A execução local desses testes não comprova hospedagem na AWS.

Na ETL, professores, departamentos, disciplinas e semestres são lidos diretamente. Cada `turmas.professores[]` gera uma associação professor/turma; as matrículas fornecem quantidade de discentes, média e classificação das notas. `nota: null` permanece null. Estudantes, vínculos, cursos e os demais conceitos são preservados na staging e na linhagem. As chaves naturais permitem conciliar o seed comum com o PostgreSQL sem perder documentos criados exclusivamente pelo CRUD MongoDB.

# Integração

```mermaid
flowchart LR
  PG[PostgreSQL] --> S[Staging JSON]
  MG[MongoDB] --> S
  CSV[CSV UFS] --> S
  S --> D[Departamento]
  D --> P[Professor]
  P --> C[Disciplina]
  C --> T[Semestre]
  T --> F[Fato turma]
```

O workflow `etl/workflows/carga-completa.hwf` executa pipelines nativas Apache Hop. `stg_postgres` usa Table Input; `stg_mongo` usa MongoDB Input; `stg_csv` usa CSV Input e JavaScript para serializar cada registro. Table Output grava `dw.staging_raw(fonte,entidade,payload)`. Não há chamadas de shell para delegar a carga a outro programa.

As 16 tabelas PostgreSQL e as 14 coleções que representam o modelo MongoDB são extraídas, incluindo inclusões dos CRUDs. Leciona e Cursa do Mongo são arrays das turmas. Usuários não levam senha ao staging. Curso, estudante, vínculo e demais conceitos não analíticos continuam rastreáveis no staging e em `dw.linhagem`; não produzem fatos sem turma/professor/disciplina associados.

`warehouse/staging.sql` define normalização e resolução de identidades: códigos CSV em maiúsculas, números com ponto/vírgula e nulos. Chaves operacionais VARCHAR, textos de apresentação e acentos são preservados. CSVs de turmas passam pelo filtro explícito `2020 <= ano <= 2026` no Hop e no SQL e exigem evidência de graduação. Como há códigos reutilizados entre níveis, o código ambíguo também precisa de nome correspondente exclusivamente ao componente G no catálogo bruto. A dimensão prioriza G; isso sozinho não autoriza incluir turmas de outro nível com o mesmo código. O dump não informa nível na disciplina: seus registros acadêmicos são mantidos, exceto quando um código oficial identifica explicitamente outro nível.

Somente professores/turmas com proveniência comum no dump recebem `OP:<id>`, pela lista explícita de `dw.chave_operacional`. Para esses originais, PostgreSQL vence o snapshot inteiro de turma, associações e notas. Novos professores/turmas usam namespace da fonte, inclusive quando IDs iguais são criados independentemente: ambos são preservados. Registros exclusivos novos do MongoDB permanecem. A marca de controle `_extracao`, produzida pela consulta PostgreSQL completa, permite suprimir um espelho original Mongo ausente da fonte autoritativa; sem a marca, ausência não é tratada como exclusão comprovada. A marca soma uma linha de controle ao staging e não gera linhagem acadêmica ou fatos.

`dw.v_conflitos_fontes` expõe atributos analíticos divergentes, colisões independentes e espelhos originais ausentes no PostgreSQL, com a decisão aplicada. Dados Mongo de um original compartilhado divergente continuam auditáveis no staging/linhagem. A política é determinística, mas não presume recência: as fontes não oferecem timestamps/versões comuns. Nunca une notas/associações de snapshots diferentes. Veja [identidades e limitações](star-schema.md).

Códigos oficiais exatos de disciplinas/departamentos dão precedência aos CSVs. Não se usam similaridade textual nem SIAPE mascarado como chave única. Dentro da fonte CSV, docentes publicados nas turmas são resolvidos por nome normalizado exato e único no cadastro público; nomes ausentes/ambíguos recebem membro inferido. Matrículas sem notas contam no total, mas não nos indicadores de aprovação; sem notas disponíveis as três métricas de notas ficam NULL.

O MongoDB Input serializa documentos BSON como Extended JSON. `dw.numero` reconhece os envelopes `$numberDecimal`, `$numberDouble`, `$numberInt` e `$numberLong`, além de notação científica e vírgula decimal. Assim uma nota Decimal128 disponível não vira NULL por causa da representação de transporte. A preparação SQL requer PostgreSQL 16 ou superior, como no Compose e no ensaio real; a conversão foi verificada em PostgreSQL 16.15.

O CSV de turmas não fornece ID único de oferta. Sua chave usa os campos públicos e um fingerprint do JSON completo: publicações distintas com o mesmo código/semestre não são descartadas arbitrariamente. Cópias exatas são deduplicadas; o staging conserva as linhas originais. O fingerprint representa conteúdo, não recência nem identidade temporal estável. A [modelagem dimensional](star-schema.md) explica o efeito nos totais e as limitações da fonte.

A ordem é limpeza staging → extração completa → departamento → professor → disciplina → semestre → fato. Cada pipeline SQL é transacional e o workflow aborta na primeira falha. Os Table Outputs da extração usam commits em lotes: o workflow inteiro não é atômico. Uma falha de extração pode deixar staging parcial, mas impede as cargas analíticas seguintes; após corrigir, reexecute desde o início. Não consulte um resultado parcial como carga concluída. A reexecução renova staging, faz UPSERT das dimensões e reconcilia a fato. Execute um workflow por DW de cada vez.

Mantenha as fontes estáveis durante a extração e entre as duas execuções usadas para provar idempotência. O PostgreSQL é lido por uma consulta, mas as coleções MongoDB e as fontes independentes não compartilham um snapshot distribuído. A apresentação deve concluir as alterações CRUD antes de iniciar o workflow.

O usuário `ufs_etl` recebe USAGE, SELECT/INSERT/UPDATE/DELETE e acesso às sequências do schema `dw`; DELETE é necessário à reconciliação. Criação do schema, alterações de privilégios e `dw:reset` usam um administrador separado. A fonte PostgreSQL pode usar outro usuário com SELECT no schema universidade; MongoDB pode usar leitor. Credenciais ficam em `.env` ou ambiente privado do Hop.

Preparação, configuração local/AWS e execução estão em [etl/README.md](../etl/README.md). Os testes não substituem o ensaio final com as credenciais AWS da avaliação.

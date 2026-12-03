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

`warehouse/staging.sql` define normalização e resolução de identidades: trim, códigos em maiúsculas, números com ponto/vírgula e nulos. Textos de apresentação e acentos são preservados. CSVs de turmas passam pelo filtro explícito `2020 <= ano <= 2026` no Hop e no SQL; as turmas CSV também exigem componente com `nivel='G'`. O dump não informa nível na disciplina: seus registros acadêmicos são mantidos, exceto quando um código oficial identifica explicitamente outro nível.

Na mesma chave operacional, a fonte PostgreSQL vence a MongoDB. Para turmas isso vale para o snapshot inteiro, inclusive associações e notas; uma associação removida no PostgreSQL não reaparece da réplica Mongo. Registros exclusivos do Mongo permanecem. Códigos oficiais exatos de disciplinas e departamentos dão precedência aos CSVs. Não se usam similaridade textual nem SIAPE mascarado como chave única. Dentro da fonte CSV, os docentes publicados nas turmas são resolvidos por nome normalizado exato e único no cadastro público; nomes ausentes/ambíguos recebem membro inferido.

A ordem é extração completa → departamento → professor → disciplina → semestre → fato. Cada pipeline SQL é transacional e o workflow aborta na primeira falha. Uma falha de extração impede as cargas analíticas seguintes. A reexecução renova staging, faz UPSERT das dimensões e reconcilia a fato. Execute um workflow por DW de cada vez.

O usuário `ufs_etl` recebe USAGE, SELECT/INSERT/UPDATE/DELETE e acesso às sequências do schema `dw`; DELETE é necessário à reconciliação. Criação do schema, alterações de privilégios e `dw:reset` usam um administrador separado. A fonte PostgreSQL pode usar outro usuário com SELECT no schema universidade; MongoDB pode usar leitor. Credenciais ficam em `.env` ou ambiente privado do Hop.

Preparação, configuração local/AWS e execução estão em [etl/README.md](../etl/README.md). Os testes não substituem o ensaio final com as credenciais AWS da avaliação.

# Esquema estrela

O database `universidade_dw` é separado do OLTP e contém o schema `dw`. `warehouse/schema.sql` cria quatro dimensões com surrogate keys e a fato. Não foram adicionadas dimensões sem função analítica.

```mermaid
erDiagram
  dim_professor ||--o{ fato_turma : sk_professor
  dim_disciplina ||--o{ fato_turma : sk_disciplina
  dim_departamento ||--o{ fato_turma : sk_departamento
  dim_semestre ||--o{ fato_turma : sk_semestre
```

| Tabela | Chave natural e atributos |
| --- | --- |
| dim_professor | Matrícula operacional; nome, jornada, formação, código e nome da lotação. CSV usa nome exato + lotação: o SIAPE público é mascarado e pode se repetir. |
| dim_disciplina | Código; nome, departamento responsável, créditos (`creditos` / `cr_total`). |
| dim_departamento | Código/sigla; nome. Aliases acadêmicos são usados somente com correspondência exata e única. |
| dim_semestre | Ano + período, com UNIQUE composto. |

**Grão:** uma turma + um professor. A chave da fato é `UNIQUE(chave_turma,sk_professor)`. Uma turma com dois professores repete suas métricas nas duas linhas: somar fatos mede participações docentes, não turmas distintas. Para totais de estudantes por turma, deduplique por `chave_turma` antes de somar.

`numero_discentes_matriculados` conta todas as matrículas; `media_notas` usa somente notas preenchidas; aprovação exige `nota >= 5` e reprovação `nota < 5`. Notas NULL não pertencem a nenhum dos dois grupos. Os CSVs não publicam notas: média, aprovados e reprovados permanecem NULL, enquanto `matriculados` fornece o total publicado.

As chaves `OP:<id>` deduplicam o dump comum entre PostgreSQL e MongoDB. As turmas CSV usam código do componente + código da turma + ano + período + campus + tipo, em namespace `CSV:`. O dump acadêmico não fornece evidência suficiente para equiparar seus IDs aos CSVs; não há merge aproximado entre esses namespaces. Disciplinas e departamentos compartilham códigos exatos, com precedência CSV oficial, depois PostgreSQL, depois MongoDB. Professor operacional tem precedência PostgreSQL sobre MongoDB.

`fonte_origem` e `id_origem` registram o vencedor em cada dimensão/fato; `dw.linhagem` preserva as identidades observadas em todas as fontes, inclusive CRUDs que não geram fatos diretamente. Membros `INFERIDO` representam referências não publicadas ou ausentes, preservando os fatos. Semestre desconhecido usa 0/0. Professores sem cadastro público conservam o nome publicado na turma em chave própria, sem inventar matrícula.

As dimensões fazem UPSERT tipo 1. A fato é reconciliada integralmente por DELETE + INSERT transacional; reexecutar não duplica o grão e reflete remoções das fontes. `warehouse/validation.sql` verifica contagens, duplicatas, FKs e métricas. `npm run test:integration` testa DW vazio, múltiplos professores, precedência, notas nulas e recarga.

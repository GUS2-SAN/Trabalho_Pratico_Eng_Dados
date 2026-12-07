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

`numero_discentes_matriculados` conta todas as matrículas; `media_notas` usa somente notas preenchidas; aprovação exige `nota >= 5` e reprovação `nota < 5`. Notas NULL não pertencem a nenhum dos dois grupos. A agregação conta as notas disponíveis: quando não há nenhuma, média, aprovados e reprovados permanecem NULL. Com notas, zero aprovados/reprovados é um resultado calculado. Turma operacional comprovadamente sem matrículas tem total zero e notas indisponíveis. Um documento MongoDB sem o array de matrículas não informa total: permanece NULL. Os CSVs não publicam notas: as três métricas permanecem NULL, enquanto `matriculados` fornece o total publicado, inclusive zero; campo vazio preserva total desconhecido.

Notas numéricas BSON, inclusive Decimal128 serializado como `{"$numberDecimal":"7.5"}`, são convertidas por `dw.numero`; expoentes como `1e-7` também são preservados. O formato Extended JSON não indica ausência de nota. Os testes distinguem esses valores de NULL.

As chaves `OP:<id>` deduplicam somente os professores e turmas com origem comum comprovada pelo dump oficial. A lista explícita fica em `dw.chave_operacional`. Novos professores/turmas usam `RELACIONAL:<id>` ou `MONGODB:<id>`; IDs iguais criados independentemente nas duas fontes continuam separados. Chaves operacionais VARCHAR preservam maiúsculas/minúsculas. Não há evidência para equiparar IDs do dump aos CSVs nem merge aproximado entre esses namespaces. Disciplinas/departamentos compartilham códigos exatos, com precedência CSV oficial, PostgreSQL e MongoDB; aliases acadêmicos só são aceitos quando únicos.

O CSV não publica ID único da oferta. Código do componente + código da turma + ano + período + campus + tipo apresentam colisões reais, inclusive ofertas distintas com docentes e matrículas diferentes. A chave técnica `CSV:<campos>|PUB:<MD5 do JSON completo>` preserva cada publicação distinta e deduplica somente cópias exatas. O hash identifica o conteúdo publicado, sem inferir qual linha seria a mais recente ou somar snapshots como se fossem a mesma turma. Uma atualização do conteúdo CSV substitui essa chave na próxima carga completa; a fonte não permite uma identidade temporal estável. Os totais por `chave_turma` contam essas publicações distintas, não uma quantidade de ofertas reais deduzida sem evidência.

Há códigos de componente reutilizados entre níveis de ensino. A dimensão prioriza o registro de graduação quando existe. Para turmas de um código presente em mais de um nível, a carga também exige correspondência exata do nome publicado com um componente exclusivamente de nível G, após trim/maiúsculas. Nome ambíguo ou não reconhecido não é aproximado: fica no staging sem fato. Códigos sem evidência de graduação são excluídos da fato CSV.

Entre originais comprovadamente compartilhados, PostgreSQL é autoritativo. A turma vencedora fornece o snapshot inteiro de associações/notas; unir arrays de fontes distintas poderia duplicar matrículas ou recuperar uma associação excluída. A marca `_extracao` confirma que o Hop leu a fonte PostgreSQL inteira: uma turma/professor original ausente nessa extração não é reintroduzido pelo espelho MongoDB. Registros exclusivos novos continuam incluídos. Alterações somente no espelho original MongoDB ficam no staging e em `dw.v_conflitos_fontes`, com a decisão aplicada; não são silenciosamente apresentadas como vencedoras. Sem timestamps ou versões comuns não é possível inferir qual alteração independente é a mais recente. Reutilizar um ID original após exclusão continua sujeito à política autoritativa; a fonte não fornece uma nova identidade de versão.

`fonte_origem` e `id_origem` registram o vencedor em cada dimensão/fato; `dw.linhagem` preserva as identidades observadas em todas as fontes, inclusive CRUDs que não geram fatos diretamente. Membros `INFERIDO` representam referências não publicadas ou ausentes, preservando os fatos. Semestre desconhecido usa 0/0. Professores sem cadastro público conservam o nome publicado na turma em chave própria, sem inventar matrícula.

As dimensões fazem UPSERT tipo 1. A fato é reconciliada integralmente por DELETE + INSERT transacional; reexecutar não duplica o grão e reflete remoções das fontes. `warehouse/validation.sql` verifica contagens, duplicatas, FKs e métricas. `npm run test:integration` testa DW vazio, múltiplos professores, precedência, notas nulas e recarga.

Dimensões sem fatos podem permanecer como histórico de chaves observadas; isso não reintroduz fatos excluídos. `INFERIDO`, `DESCONHECIDO` e semestre 0/0 são identificadores técnicos de ausência, não atributos acadêmicos inventados. A consulta de validação informa as quantidades de membros inferidos.

Para contar estudantes sem repetir a turma por docente, mantendo explícita a falta de informação:

```sql
WITH turmas AS (
  SELECT chave_turma, max(numero_discentes_matriculados) matriculados
  FROM dw.fato_turma GROUP BY chave_turma
)
SELECT count(*) turmas,
       count(*) FILTER (WHERE matriculados IS NULL) totais_desconhecidos,
       sum(matriculados) matriculas_conhecidas
FROM turmas;
```

Não some médias de turma nem interprete `matriculas_conhecidas` como total completo se houver turmas desconhecidas. As linhas de uma mesma turma repetem a mesma métrica; a chave inclui a fonte quando necessário.

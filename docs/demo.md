# Roteiro da apresentação

Use um ambiente local isolado para ensaiar as três partes. Para a avaliação na AWS, siga o [guia AWS](aws.md) e confirme as conexões com `npm run aws:verify`. Os resultados dos dois ambientes estão no [relatório de validação](validacao.md).

## Preparar

1. Escolha um ambiente de ensaio autorizado, separado de dados compartilhados que devam ser preservados. Configure as conexões privadas conforme [AWS](aws.md), o projeto/ambiente Hop e os CSVs conforme [ETL](etl.md). Confirme as regras de rede e o usuário `ufs_etl`. Não execute os resets abaixo em um ambiente compartilhado sem autorização explícita.
2. Execute `npm run build`, `npm run lint`, `npm run test` e `npm run test:integration`. Inicie `npm run dev` e abra `http://localhost:3000`.
3. Mantenha abertas as consultas PostgreSQL da fonte, MongoDB e PostgreSQL do DW. Não restaure os bancos durante o CRUD: o reset apaga alterações.
4. Confira `/health` das APIs em `http://localhost:3001/health` e `http://localhost:3002/health`. Ambos devem responder 200; o dashboard deve mostrar online.

## Parte 1 — PostgreSQL

Selecione **Parte 1 / PostgreSQL**. Antes de criar, confirme que os identificadores de exemplo estão livres; se houver conflito, escolha outros e ajuste as consultas. Anote o ID da turma gerada.

| Tela | Criar | Demonstrar |
| --- | --- | --- |
| Usuários | CPF `9000000000001`, nome `Docente Demonstração`, login `demo.rel` | Listar, visualizar; editar o nome e os arrays de contatos |
| Professores | Matrícula `DEMO001`, selecionar o usuário e um departamento existente, formação Doutorado, jornada DE | Visualizar os nomes dos JOINs; editar formação ou salário |
| Turmas | Selecionar disciplina e período existentes; número `9901`; deixar ID vazio | Visualizar; editar o número para `9902` |
| Leciona | Selecionar a turma criada e o professor `DEMO001` | Visualizar a chave composta; editar para outro professor existente e depois voltar |

Após cada gravação, mostre a confirmação, a listagem atualizada e a consulta correspondente:

```sql
SELECT cpf, nome, email, telefone, login FROM universidade.usuario WHERE cpf = 9000000000001;
SELECT * FROM universidade.professor WHERE mat_professor = 'DEMO001';
SELECT * FROM universidade.turma WHERE numero IN (9901, 9902);
SELECT * FROM universidade.leciona WHERE mat_professor = 'DEMO001';
```

Demonstre um erro de chave duplicada. Para FKs, enums e matrícula com oito caracteres, use os testes da API: a interface também valida o limite da matrícula e oferece referências existentes e valores de enum nos selects. Arrays podem ser editados como JSON: `[]`, `[""]`, `["valor,com,vírgula", null]` e campo vazio representam valores distintos. Edite apenas o nome e confira que arrays e textos existentes sem alteração foram preservados. Exclua a associação, a turma, o professor e o usuário, nessa ordem, mostrando os SELECTs vazios. Recrie esse conjunto antes da ETL para demonstrar que registros novos também alimentam a integração.

## Parte 2 — MongoDB

Selecione **Parte 2 / MongoDB**. A navegação deve mudar para usuários, estudantes, cursos e vínculos.

| Tela | Criar | Demonstrar |
| --- | --- | --- |
| Usuários | CPF `9000000000002`, nome `Estudante Demonstração`, login `demo.mongo` | Consultar; editar o nome |
| Estudantes | Matrícula `DEMO002`, selecionar o usuário; ano de ingresso `2026` | Consultar; editar MC |
| Cursos | Nome `Curso Demonstração`, turno Noturno, nível Graduação; ID automático | Consultar; editar campus |
| Vínculos | Selecionar estudante e curso criados; situação Ativo | Consultar; editar situação ou data |

Confira os efeitos no database MongoDB selecionado na URI (`atividade2` na AWS):

```javascript
db.usuarios.find({cpf: "9000000000002"})
db.estudantes.find({mat_estudante: "DEMO002"})
db.cursos.find({nome: "Curso Demonstração"})
db.vinculos.find({mat_estudante: "DEMO002"})
```

Mostre a edição de uma chave e a propagação às referências; anote a nova chave e use-a nas consultas e na limpeza. Exclua o curso: o vínculo deve permanecer com `curso: null`. Exclua vínculo, estudante e usuário e confirme a remoção. Se quiser conservar exemplos na staging, recrie-os antes da carga. Abra [modelagem](mongodb-modeling.md), o validator da coleção e os índices; execute `npm run db:nosql:verify` para mostrar rejeições de domínio/duplicatas e a auditoria de referências. Referências inexistentes são rejeitadas pela API, não por uma FK nativa do MongoDB.

## Parte 3 — Apache Hop

1. Confira novamente o database de ensaio autorizado e execute `npm run dw:reset`, que usa `DW_ADMIN_USER`/`DW_ADMIN_PASSWORD`. O workflow continua usando `ufs_etl`, sem TRUNCATE nem CREATE.
2. Mostre que `dw.dim_professor`, `dw.dim_disciplina`, `dw.dim_departamento`, `dw.dim_semestre` e `dw.fato_turma` estão vazias.
3. No Apache Hop, abra [carga-completa.hwf](../etl/workflows/carga-completa.hwf), selecione o ambiente configurado e execute. Aguarde staging, dimensões e fato concluírem sem erros. `npm run etl:run` também invoca esse mesmo workflow no runtime nativo do Hop.
4. Execute `npm run dw:verify` ou [validation.sql](../warehouse/validation.sql). Mostre contagens, origens e a ausência de duplicatas, FKs quebradas e métricas inconsistentes.
5. Consulte as dimensões e a fato. Identifique o professor e a turma criados no CRUD relacional pela chave de origem e confirme o registro na staging/linhagem. Dados sem associação analítica não devem criar fatos fictícios.
6. Mostre uma matrícula com nota nula: ela conta como matriculado, mas não como aprovado/reprovado e não entra na média. Se nenhuma nota da turma estiver disponível, média/aprovados/reprovados ficam NULL. Com notas disponíveis, zero aprovados ou reprovados é um resultado calculado. Para CSVs sem notas, as métricas de notas permanecem NULL.
7. Explique que uma turma com dois professores gera duas linhas com métricas repetidas; somar essas linhas sem considerar o grão duplica o total da turma. Execute o workflow novamente e mostre que a quantidade não cresce por duplicação.

```sql
SELECT * FROM dw.dim_departamento LIMIT 5;
SELECT * FROM dw.dim_professor WHERE mat_professor_origem = 'DEMO001';
SELECT * FROM dw.dim_disciplina LIMIT 5;
SELECT * FROM dw.dim_semestre ORDER BY ano, periodo;
SELECT fonte_origem, count(*) FROM dw.fato_turma GROUP BY fonte_origem;
SELECT * FROM dw.fato_turma LIMIT 10;
SELECT * FROM dw.fato_turma
WHERE numero_aprovados + numero_reprovados > numero_discentes_matriculados;
```

A última consulta deve retornar zero linhas. Registre o log Hop e as contagens do ensaio no ambiente AWS antes de considerar a apresentação pronta.

`/dw` é um roteiro e não informa conexão ou métricas em tempo real. Use os SELECTs no database correto; ausência de resultado no navegador não é evidência de DW vazio. Após o ensaio, remova somente os registros de demonstração identificados, pela ordem indicada nos CRUDs; não use reset como limpeza de um ambiente compartilhado. O diagnóstico de API, rede, SSL, MongoDB, CSVs, plugins e permissões está no [procedimento AWS e de operação](aws.md).

## Checklist da avaliação

Marque após executar no ambiente que será usado na apresentação.

- [ ] `npm ci`, build, lint, testes e integração concluídos; [matriz de requisitos](requisitos.md) revisada com resultados da versão atual.
- [ ] Ambiente de ensaio autorizado identificado; nenhum reset será executado em dados compartilhados sem autorização.
- [ ] PostgreSQL da Parte 1 e DW acessíveis no AWS RDS; MongoDB acessível na AWS.
- [ ] Dump oficial restaurado com todas as tabelas, matrículas de sete caracteres e sequências ajustadas.
- [ ] APIs com health 200; interface mostra a parte correta e os nomes nas referências.
- [ ] Indisponibilidade aparece como indisponível; arrays vazios, strings vazias e null sobrevivem à edição de outros campos.
- [ ] CRUD completo de usuário, professor, turma e leciona; chave composta e erros de restrição demonstráveis.
- [ ] CRUD completo de usuário, estudante, curso e vínculo no MongoDB; alteração de chaves e SET NULL conferidos.
- [ ] Validators, índices, seed e auditoria de referências MongoDB executados; modo de transações conhecido.
- [ ] Dez CSVs oficiais preparados: unidades, componentes, docentes e turmas de 2020 a 2026; `CSV_DIR` e manifest conferidos.
- [ ] Projeto/ambiente Apache Hop, plugins e conexões configurados sem credenciais versionadas.
- [ ] `ufs_etl` possui somente as permissões necessárias; reset administrativo testado separadamente.
- [ ] DW vazio antes do ensaio; workflow nativo concluído com as três fontes e fato carregada após as dimensões.
- [ ] Registros criados no CRUD aparecem nas fontes e na integração correspondente; precedência e origem explicadas.
- [ ] Queries de validação sem duplicatas, FKs quebradas ou métricas incoerentes; notas nulas e dados indisponíveis tratados corretamente.
- [ ] Segunda carga mantém os resultados sem duplicação; efeito do grão turma/professor explicado.
- [ ] [Roteiro da demonstração](demo.md) ensaiado, com log Hop e consultas finais disponíveis.
- [ ] Grupo revisou e executou os exemplos do [guia de estudo](guia-estudo.md), conferiu as regras da disciplina sobre IA e ajustou a [declaração](arquitetura.md#assistência-de-inteligência-artificial) ao uso real.

AWS e execução nativa do Hop precisam de evidências próprias. Aprovação nos testes locais não marca esses itens automaticamente.

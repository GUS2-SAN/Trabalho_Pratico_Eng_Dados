# Modelagem documental — Parte 2

O modelo oficial `universidade` é a referência dos conceitos e das restrições. PostgreSQL continua com o schema original, inclusive `data_fom` e o domínio de matrícula com sete caracteres. MongoDB é uma segunda implementação do domínio acadêmico, adequada à leitura da oferta de uma turma e de suas associações em um documento. Não substitui o banco relacional da Parte 1.

## Fonte canônica, incorporação e referências

`usuarios` é a fonte única dos atributos pessoais. Estudantes e professores guardam somente a referência `cpf`: uma pessoa pode ter os dois papéis sem que nome, login ou senha precisem ser sincronizados. Esses documentos possuem identidades e ciclos de vida próprios; apagar o usuário não deve apagar a carreira ou o histórico acadêmico.

Uma turma incorpora `professores[]` (associação leciona) e `matriculas[]` (associação cursa, contendo matrícula e nota). Cada associação existe somente no contexto de uma turma. A leitura para a ETL obtém professores e notas com uma única leitura do documento. O nome do professor e os atributos da disciplina continuam canônicos nas respectivas coleções; incorporar uma referência não significa copiar atributos.

As demais entidades têm identidade própria, compartilhamento entre documentos ou ciclo de vida independente. Alocações permanecem separadas para garantir com índice composto a exclusividade global de horário e sala. Planos permanecem separados porque sua chave `(mat_estudante, ano)` é global e independe do projeto. O resultado são 14 coleções de domínio para 16 conceitos, além de `counters` para os dois identificadores sequenciais expostos pelo CRUD.

Não se incorporam arrays ilimitados de vínculos ao estudante: vínculos podem ser consultados e alterados independentemente. Para o tamanho acadêmico das turmas, os arrays de associações são pequenos. O limite de documento de 16 MiB exige reavaliar essa decisão se a aplicação passar a representar turmas com milhões de inscrições.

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

CPFs são strings numéricas **canônicas**, equivalentes ao domínio `NUMERIC(13)` (por exemplo, `000123` vira `123`). Não se inventa a exigência de onze dígitos, nem verificação de dígito verificador inexistente no schema. Matrículas possuem no máximo sete caracteres. `mc` reproduz `DECIMAL(2)`, com arredondamento para inteiro e precisão de dois dígitos; valores fora de zero a dez são aceitos quando cabem no tipo oficial. Notas não têm CHECK no dump e não recebem limite artificial. Créditos respeitam `1 <= creditos < 12`; orçamento, quando não nulo, deve ser maior que zero.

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

Com `MONGO_TRANSACTIONS=auto`, o startup usa `hello` para detectar replica set ou mongos e habilitar transações multi-documento. Atualização de chave e propagação de referências, assim como exclusão e SET NULL/CASCADE, são concluídas na mesma transação. Configure `required` na AWS quando essa garantia for necessária; o startup falha sem suporte. As operações de API são serializadas por processo para impedir corridas entre verificações e exclusões concorrentes nessa instância.

Um MongoDB standalone não oferece transações multi-documento. Nesse modo, a aplicação continua utilizável com **uma única instância escritora** da API. Uma fila serializa operações nessa instância, mas não oferece rollback se o processo cair no meio de uma sequência, nem protege contra edições diretas ou outra instância da API. A precedência de verificações e índices reduz alterações parciais; após interrupção, execute o auditor de referências e repita a operação ou restaure o seed. Não se apresenta essa limitação como equivalência à atomicidade do PostgreSQL. Para demonstração de garantias transacionais, use o replica set local/AWS configurado no projeto.

## Seed, testes e uso pela Parte 3

`export-seed.py` converte apenas as instruções conhecidas do arquivo oficial, sem modificar o SQL. O JSON resultante inclui SHA256 de origem; `04-seed.js` faz UPSERT por chave natural e restaura datas BSON. Não cria alunos, salas ou notas fictícias. Coleções vazias continuam com esquema e índices.

`05-validation-tests.js` tenta inserir curso sem nome, enum inválido, matrícula longa, chave duplicada e inscrição duplicada no mesmo documento, exigindo rejeição do banco. `apps/api-nosql/test/integration.test.ts`, com `MONGO_TEST_URI`, exercita o CRUD real das quatro entidades, referências inexistentes, UNIQUE, SET NULL, CASCADE de cursa, mudança de chave e conflito de plano. A integração cria e remove exclusivamente um database temporário com nome próprio.

Na ETL, professores, departamentos, disciplinas e semestres são lidos diretamente. Cada `turmas.professores[]` gera uma associação professor/turma; as matrículas fornecem quantidade de discentes, média e classificação das notas. `nota: null` permanece null. Estudantes, vínculos, cursos e os demais conceitos são preservados na staging e na linhagem. As chaves naturais permitem conciliar o seed comum com o PostgreSQL sem perder documentos criados exclusivamente pelo CRUD MongoDB.

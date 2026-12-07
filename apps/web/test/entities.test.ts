import assert from "node:assert/strict";
import test from "node:test";
import { displayValue, entities, entityPath, formValues, serializeForm } from "../src/lib/entities";

test("cada parte expõe exatamente os CRUDs do enunciado", () => {
  assert.deepEqual(entities.relacional.map(entity => entity.key), ["usuarios", "professores", "turmas", "leciona"]);
  assert.deepEqual(entities.nosql.map(entity => entity.key), ["usuarios", "estudantes", "cursos", "vinculos"]);
});

test("leciona mantém as duas chaves originais na URL durante edição", () => {
  const entity = entities.relacional[3];
  assert.equal(entityPath(entity, { id_turma: 5, mat_professor: "P/1" }), "leciona/5/P%2F1");
  assert.deepEqual(serializeForm(entity, { id_turma: "8", mat_professor: "P2" }, true), { id_turma: 8, mat_professor: "P2" });
});

test("formulário de turma converte a seleção do semestre na FK composta", () => {
  const entity = entities.relacional[2];
  assert.equal(formValues(entity, { ano: 2026, semestre: 2 })._semestre, "2026|2");
  const payload = serializeForm(entity, { id_turma: "", cod_disc: "COMP001", numero: "1", _semestre: "2026|2" }, false);
  assert.deepEqual(payload, { cod_disc: "COMP001", numero: 1, ano: 2026, semestre: 2 });
});

test("usuário preserva senha na edição e converte arrays e nulls", () => {
  const entity = entities.relacional[0];
  const payload = serializeForm(entity, { cpf: "1234567890123", nome: "Ana", email: "a@ufs.br, b@ufs.br", telefone: "", senha: "" }, true);
  assert.equal(payload.cpf, "1234567890123");
  assert.deepEqual(payload.email, ["a@ufs.br", "b@ufs.br"]);
  assert.equal(payload.telefone, null);
  assert.equal(Object.hasOwn(payload, "senha"), false);
});

test("MC não impõe faixa adicional e campos opcionais viram null", () => {
  const entity = entities.nosql[1];
  const payload = serializeForm(entity, { mat_estudante: "E123456", cpf: "", mc: "42", ano_ingresso: "" }, false);
  assert.equal(payload.mc, 42);
  assert.equal(payload.cpf, null);
});

test("editar outro atributo preserva arrays vazios, null e strings vazias oficiais", () => {
  const entity = entities.relacional[0];
  for (const fields of [
    { email: [], telefone: [], login: "" },
    { email: null, telefone: null, login: null },
    { email: ["texto,com,vírgula", "", null], telefone: [null, "123"], login: "" },
  ]) {
    const original = { cpf: "1", nome: "Nome anterior", ...fields };
    const values = { ...formValues(entity, original), nome: "Nome atualizado" };
    const body = serializeForm(entity, values, true, original);
    assert.equal(body.nome, "Nome atualizado");
    assert.deepEqual(body.email, original.email);
    assert.deepEqual(body.telefone, original.telefone);
    assert.equal(body.login, original.login);
  }
});

test("arrays JSON permitem representar vazio, elementos null, string vazia e vírgulas", () => {
  const entity = entities.relacional[0];
  const body = serializeForm(entity, { cpf: "1", nome: "Teste", email: '["a,b", "", null]', telefone: "[]" }, false);
  assert.deepEqual(body.email, ["a,b", "", null]);
  assert.deepEqual(body.telefone, []);
  assert.throws(() => serializeForm(entity, { email: "[" }, false), /array JSON válido/);
  assert.throws(() => serializeForm(entity, { email: "[1]" }, false), /somente textos e null/);
});

test("data de leitura ISO volta ao formato de data aceito pelas APIs", () => {
  const entity = entities.relacional[0];
  const original = { cpf: "1", nome: "Teste", data_nascimento: "2000-01-02T00:00:00.000Z" };
  assert.equal(serializeForm(entity, formValues(entity, original), true, original).data_nascimento, "2000-01-02");
});

test("valores desconhecidos são distintos de zero na apresentação", () => {
  assert.equal(displayValue(null), "—");
  assert.equal(displayValue(undefined), "—");
  assert.equal(displayValue(0), "0");
  assert.equal(displayValue([]), "[]");
});

test("CPF não recebe limite lexical e matrículas contam caracteres Unicode", () => {
  const user = entities.relacional[0];
  assert.equal(user.fields.find(field => field.name === "cpf")?.maxLength, undefined);
  assert.equal(serializeForm(user, { cpf: "000000000000000000000001", nome: "Teste" }, false).cpf, "000000000000000000000001");
  const professor = entities.relacional[1];
  assert.equal(serializeForm(professor, { mat_professor: "😀😀😀😀😀😀😀" }, false).mat_professor, "😀😀😀😀😀😀😀");
  assert.throws(() => serializeForm(professor, { mat_professor: "😀😀😀😀😀😀😀😀" }, false), /no máximo 7 caracteres/);
});

test("textos que começam com uma data não são truncados e datas usam metadados", () => {
  assert.equal(displayValue("2026-01-01 - turma teste"), "2026-01-01 - turma teste");
  assert.equal(displayValue("2026-01-01T00:00:00.000Z"), "2026-01-01T00:00:00.000Z");
  assert.equal(displayValue("2026-01-01T00:00:00.000Z", "date"), "2026-01-01");
});

test("leitura de arrays preserva elementos vazios, null e vírgulas", () => {
  assert.equal(displayValue([null]), "[null]");
  assert.equal(displayValue([""]), '[""]');
  assert.notEqual(displayValue(["a, b"]), displayValue(["a", "b"]));
});

test("chaves vazias e segmentos ponto usam query sem normalização de caminho", () => {
  for (const key of ["", ".", ".."]) {
    for (const [entity, row, name] of [
      [entities.relacional[1], { mat_professor: key }, "mat_professor"],
      [entities.relacional[3], { id_turma: 1, mat_professor: key }, "mat_professor"],
      [entities.nosql[1], { mat_estudante: key }, "mat_estudante"],
    ] as const) {
      const url = new URL(`/api/proxy/relacional/${entityPath(entity, row)}`, "http://localhost");
      assert.equal(url.pathname, `/api/proxy/relacional/${entity.key}`);
      assert.equal(url.searchParams.get(name), key);
      if (entity.key === "leciona") assert.equal(url.searchParams.get("id_turma"), "1");
    }
  }
});

test("formulários distinguem matrícula vazia de FK null sem alterar o valor persistido", () => {
  const professor = entities.relacional[1];
  const student = entities.nosql[1];
  assert.equal(professor.fields.find(field => field.name === "mat_professor")?.allowEmpty, true);
  assert.equal(student.fields.find(field => field.name === "mat_estudante")?.allowEmpty, true);
  assert.equal(serializeForm(professor, formValues(professor, { mat_professor: "" }), false).mat_professor, "");
  const association = entities.relacional[3];
  const emptyKey = formValues(association, { id_turma: 1, mat_professor: "" });
  const noReference = formValues(association, { id_turma: 1, mat_professor: null });
  assert.notEqual(emptyKey.mat_professor, noReference.mat_professor);
  assert.notEqual(emptyKey.mat_professor, "", "a opção de chave vazia não é o placeholder HTML");
  assert.equal(serializeForm(association, emptyKey, false).mat_professor, "");
  assert.equal(serializeForm(association, noReference, false).mat_professor, null);
  const link = entities.nosql[3];
  assert.equal(serializeForm(link, formValues(link, { mat_estudante: "" }), false).mat_estudante, "");
  assert.equal(serializeForm(link, formValues(link, { mat_estudante: null }), false).mat_estudante, null);
  assert.equal(serializeForm(link, formValues(link, { mat_estudante: "null" }), false).mat_estudante, "null");
});

test("salário mantém o texto original para validação SQL sem coerção antecipada", () => {
  const professor = entities.relacional[1];
  for (const salary of ["1e-1000", "0b10", "123.45", "1.25e3", "0"]) {
    assert.equal(serializeForm(professor, { mat_professor: "P1", salario: salary }, false).salario, salary);
  }
  assert.equal(serializeForm(professor, { mat_professor: "P1", salario: "" }, false).salario, null);
  assert.equal(serializeForm(entities.nosql[1], { mat_estudante: "E1", mc: "42", ano_ingresso: "2026" }, false).mc, 42);
});

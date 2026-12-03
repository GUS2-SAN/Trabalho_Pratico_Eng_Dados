import assert from "node:assert/strict";
import test from "node:test";
import { entities, entityPath, formValues, serializeForm } from "../src/lib/entities";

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

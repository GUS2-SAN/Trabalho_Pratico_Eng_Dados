import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createApp } from "../src/app.js";
import type { Database } from "../src/database/pool.js";
import { ApiError } from "../src/errors/ApiError.js";
import { translateError } from "../src/errors/errorHandler.js";
import { CrudRepository } from "../src/repositories/CrudRepository.js";
import { validateEntity, validateKeys } from "../src/validators/entityValidator.js";

test("validação segue NUMERIC(13), matrículas de sete caracteres e nulabilidade oficial", () => {
  assert.equal(validateEntity("usuarios", { cpf: "0000000000001", nome: "" }).cpf, "1");
  assert.equal(validateEntity("usuarios", { cpf: "-1234567890123", nome: "Maria" }).cpf, "-1234567890123");
  assert.throws(() => validateEntity("usuarios", { cpf: "12345678901234", nome: "Maria" }), ApiError);
  assert.throws(() => validateEntity("usuarios", { cpf: "1" }), ApiError);
  assert.throws(() => validateEntity("usuarios", { cpf: "1", nome: "Maria", email: "a@b" }), ApiError);
  assert.deepEqual(validateEntity("usuarios", { cpf: "1", nome: "Maria", email: ["a@b", null] }).email, ["a@b", null]);
  assert.equal(validateEntity("professores", { mat_professor: "P123456", salario: -1 }).salario, -1);
  assert.throws(() => validateEntity("professores", { mat_professor: "P1234567" }), ApiError);
  assert.equal(validateEntity("professores", { mat_professor: "P1" }).cpf, null);
  assert.throws(() => validateEntity("professores", { mat_professor: "P1", formacao: "PhD" }), ApiError);
  assert.throws(() => validateEntity("professores", { mat_professor: "P1", tipo_jornada_trabalho: "30h" }), ApiError);
  assert.throws(() => validateEntity("professores", { mat_professor: "P1", data_admissao: "2024-02-30" }), ApiError);
});

test("turma usa sequência, respeita SMALLINT e permite NULL parcial da FK composta", () => {
  const row = validateEntity("turmas", { cod_disc: "COMP0001", numero: 0, ano: null, semestre: 2 });
  assert.equal(Object.hasOwn(row, "id_turma"), false);
  assert.equal(row.ano, null);
  assert.throws(() => validateEntity("turmas", { numero: 1 }), ApiError);
  assert.throws(() => validateEntity("turmas", { cod_disc: "X", ano: 40000 }), ApiError);
  assert.throws(() => validateEntity("turmas", { cod_disc: "X", numero: "1 OR 1=1" }), ApiError);
});

test("atualização permite mudar chaves, preserva senha omitida e não aceita campos desconhecidos", () => {
  const data = validateEntity("usuarios", { nome: "Novo" }, ["123"]);
  assert.equal(data.cpf, "123");
  assert.equal(Object.hasOwn(data, "senha"), false);
  assert.equal(validateEntity("usuarios", { cpf: "456", nome: "Novo" }, ["123"]).cpf, "456");
  assert.throws(() => validateEntity("usuarios", { cpf: "123", nome: "A", admin: true }), ApiError);
  assert.deepEqual(validateKeys("leciona", ["10", "P100"]), [10, "P100"]);
});

test("SQL mantém valores como parâmetros e usa as duas colunas da PK de leciona", async () => {
  const queries: { sql: string; values?: unknown[] }[] = [];
  const db: Database = { async query(sql, values) { queries.push({ sql, values }); return { rows: [{ id_turma: 2, mat_professor: "P2" }] }; } };
  const repository = new CrudRepository(db);
  await repository.find("leciona", [1, "P1"]);
  assert.match(queries[0].sql, /l.id_turma = \$1 AND l.mat_professor = \$2/);
  assert.deepEqual(queries[0].values, [1, "P1"]);
  await repository.update("leciona", [1, "P1"], { id_turma: 2, mat_professor: "P2" });
  assert.match(queries[1].sql, /WHERE id_turma = \$3 AND mat_professor = \$4/);
  assert.deepEqual(queries[1].values, [2, "P2", 1, "P1"]);
  await repository.delete("leciona", [2, "P2"]);
  assert.match(queries[2].sql, /WHERE id_turma = \$1 AND mat_professor = \$2/);
  const malicious = "Robert'); DROP SCHEMA universidade CASCADE;--";
  await repository.create("usuarios", { cpf: "9", nome: malicious });
  assert.equal(queries[3].sql.includes(malicious), false);
  assert.deepEqual(queries[3].values, ["9", malicious]);
  assert.equal(queries[3].sql.includes("RETURNING cpf, nome"), true);
  await repository.create("turmas", { cod_disc: "COMP0001", numero: 1, ano: null, semestre: null });
  assert.doesNotMatch(queries[4].sql, /\(id_turma/);
});

test("restrições e indisponibilidade PostgreSQL viram erros HTTP úteis", () => {
  assert.equal(translateError({ code: "23505", constraint: "uq_turma" }).status, 409);
  assert.match(translateError({ code: "23505", constraint: "uq_turma" }).message, /disciplina/);
  assert.equal(translateError({ code: "23503", constraint: "fk_alocacao" }).code, "FOREIGN_KEY_VIOLATION");
  assert.match(translateError({ code: "23503", constraint: "fk_alocacao" }).message, /departamento/);
  for (const code of ["23502", "23514", "22001", "22P02", "22003"]) assert.equal(translateError({ code }).status, 422);
  assert.equal(translateError({ code: "ECONNREFUSED" }).status, 503);
  assert.equal(translateError({ code: "08006" }).status, 503);
  assert.equal(translateError(new Error("password=secret")).message.includes("secret"), false);
});

test("contratos HTTP CRUD das quatro entidades, chave composta, validação e erros", async () => {
  let rows: Record<string, unknown>[] = [{ cpf: "123", nome: "Maria" }];
  let simulatedError: unknown;
  const queries: { sql: string; values?: unknown[] }[] = [];
  const db: Database = { async query(sql, values) {
    queries.push({ sql, values });
    if (simulatedError) throw simulatedError;
    return { rows };
  } };
  const server = createApp(db).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  const request = (path: string, method = "GET", body?: unknown) => fetch(`${base}${path}`, {
    method, headers: { "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  try {
    assert.deepEqual(await (await request("/health")).json(), { status: "ok", database: "postgresql" });
    const examples: [string, string, Record<string, unknown>][] = [
      ["usuarios", "123", { cpf: "123", nome: "Maria", senha: "teste" }],
      ["professores", "P100", { mat_professor: "P100", cpf: "123", formacao: "Doutorado" }],
      ["turmas", "100", { cod_disc: "COMP0001", numero: 1, ano: 2024, semestre: 1 }],
      ["leciona", "100/P100", { id_turma: 100, mat_professor: "P100" }],
    ];
    for (const [entity, key, body] of examples) {
      const endpoint = `/api/relacional/${entity}`;
      assert.equal((await request(endpoint)).status, 200);
      assert.equal((await request(`${endpoint}/${key}`)).status, 200);
      assert.equal((await request(endpoint, "POST", body)).status, 201);
      assert.equal((await request(`${endpoint}/${key}`, "PUT", body)).status, 200);
      assert.equal((await request(`${endpoint}/${key}`, "DELETE")).status, 204);
    }
    for (const lookup of ["departamentos", "disciplinas", "semestres", "stats"]) assert.equal((await request(`/api/relacional/${lookup}`)).status, 200);
    assert.equal((await request("/api/relacional/usuarios", "POST", { cpf: "123" })).status, 422);
    assert.equal((await request("/api/relacional/professores", "POST", { mat_professor: "12345678" })).status, 422);
    assert.equal((await request("/api/relacional/leciona/100")).status, 404);
    simulatedError = { code: "23505", constraint: "uq_turma" };
    assert.equal((await request("/api/relacional/turmas", "POST", { cod_disc: "COMP0001" })).status, 409);
    simulatedError = { code: "23503", constraint: "fk_usuario" };
    const failed = await request("/api/relacional/professores", "POST", { mat_professor: "P1", cpf: "3" });
    assert.equal(failed.status, 422);
    assert.equal((await failed.json()).error.code, "FOREIGN_KEY_VIOLATION");
    simulatedError = undefined;
    rows = [];
    assert.equal((await request("/api/relacional/usuarios/1")).status, 404);
    assert.equal((await request("/api/relacional/usuarios/1", "DELETE")).status, 404);
    simulatedError = { code: "ECONNREFUSED" };
    assert.equal((await request("/health")).status, 503);
    assert(queries.some(query => /DELETE FROM universidade.leciona WHERE id_turma = \$1 AND mat_professor = \$2/.test(query.sql)));
  } finally {
    server.close();
    server.closeAllConnections();
  }
});

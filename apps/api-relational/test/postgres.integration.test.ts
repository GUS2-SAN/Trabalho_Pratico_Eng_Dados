import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { Pool } from "pg";
import { createApp } from "../src/app.js";
import type { Database } from "../src/database/pool.js";

test("PostgreSQL real: CRUD, UNIQUE, FK, CASCADE e SET NULL no schema oficial", { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  const client = await pool.connect();
  await client.query("BEGIN");
  // Cada chamada usa savepoint para poder continuar após uma violação esperada.
  const database: Database = { async query(sql, values) {
    await client.query("SAVEPOINT api_request");
    try { const result = await client.query(sql, values); await client.query("RELEASE SAVEPOINT api_request"); return result; }
    catch (error) { await client.query("ROLLBACK TO SAVEPOINT api_request"); throw error; }
  } };
  const server = createApp(database).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}/api/relacional`;
  const request = (path: string, method = "GET", body?: unknown) => fetch(`${base}${path}`, {
    method, headers: { "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  try {
    await client.query("INSERT INTO universidade.departamento(cod_depto,nome) VALUES ('ZTST','Teste de integração')");
    await client.query("INSERT INTO universidade.disciplina(cod_disc,nome,creditos,depto_responsavel) VALUES ('ZTST001','Disciplina teste',4,'ZTST')");
    await client.query("INSERT INTO universidade.semestre(ano,semestre) VALUES (30000,1)");
    const cpf = "9900000000001";
    const user = { cpf, nome: "Usuário integração", email: ["teste@example.org"], telefone: ["123"], login: "teste-integracao-relacional" };
    assert.equal((await request("/usuarios", "POST", user)).status, 201);
    assert.equal((await request("/usuarios", "POST", user)).status, 409);
    const professor = { mat_professor: "ZTST001", cpf, departamento: "ZTST", formacao: "Doutorado", tipo_jornada_trabalho: "DE" };
    assert.equal((await request("/professores", "POST", professor)).status, 201);
    assert.equal((await request("/professores", "POST", { mat_professor: "ZTST003", cpf: "9900000000099" })).status, 422);
    assert.equal((await request("/professores", "POST", { mat_professor: "ZTST003", formacao: "Inválido" })).status, 422);
    assert.equal((await request("/usuarios", "POST", { cpf: "9900000000003" })).status, 422);
    const turma = { cod_disc: "ZTST001", numero: 9999, ano: 30000, semestre: 1 };
    const turmaResponse = await request("/turmas", "POST", turma);
    assert.equal(turmaResponse.status, 201);
    const created = await turmaResponse.json();
    assert.equal((await request("/turmas", "POST", turma)).status, 409);
    assert.equal((await request("/turmas", "POST", { ...turma, numero: 2, semestre: 2 })).status, 422);
    const occupiedId = Number((await client.query("SELECT last_value + 1 AS next_id FROM universidade.seq_turma")).rows[0].next_id);
    assert.equal((await request("/turmas", "POST", { ...turma, id_turma: occupiedId, numero: 10001 })).status, 201);
    const afterManual = await request("/turmas", "POST", { ...turma, numero: 10002 });
    assert.equal(afterManual.status, 201);
    assert.equal((await afterManual.json()).id_turma, occupiedId + 1);
    assert.equal((await request("/turmas", "POST", { ...turma, numero: 10001 })).status, 409);
    for (const key of ["", ".", ".."]) {
      const professorQuery = "/professores?" + new URLSearchParams({ mat_professor: key });
      const associationQuery = "/leciona?" + new URLSearchParams({ id_turma: String(created.id_turma), mat_professor: key });
      assert.equal((await request("/professores", "POST", { mat_professor: key })).status, 201);
      assert.equal((await (await request(professorQuery)).json()).mat_professor, key);
      assert.equal((await request(professorQuery, "PUT", { salario: "100.25" })).status, 200);
      assert.equal((await request("/leciona", "POST", { id_turma: created.id_turma, mat_professor: key })).status, 201);
      assert.equal((await request(associationQuery)).status, 200);
      assert.equal((await request(associationQuery, "PUT", {})).status, 200);
      assert.equal((await request(associationQuery, "DELETE")).status, 204);
      assert.equal((await request(professorQuery, "DELETE")).status, 204);
    }
    for (const input of ["1e-1000", "0b10"]) {
      assert.equal((await request("/professores", "POST", { mat_professor: "ZTST003", salario: input })).status, 422);
    }
    const association = { id_turma: created.id_turma, mat_professor: "ZTST001" };
    assert.equal((await request("/leciona", "POST", association)).status, 201);
    assert.equal((await request("/leciona", "POST", association)).status, 409);
    assert.equal((await request(`/leciona/${created.id_turma}/ZTST001`)).status, 200);
    assert.equal((await request("/professores/ZTST001", "PUT", { ...professor, mat_professor: "ZTST002" })).status, 200);
    assert.equal((await request(`/leciona/${created.id_turma}/ZTST001`)).status, 404);
    assert.equal((await request(`/leciona/${created.id_turma}/ZTST002`)).status, 200);
    assert.equal((await request(`/usuarios/${cpf}`, "PUT", { ...user, cpf: "9900000000002", nome: "Atualizado" })).status, 200);
    assert.equal((await (await request("/professores/ZTST002")).json()).cpf, "9900000000002");
    assert.equal((await request("/usuarios/9900000000002", "DELETE")).status, 204);
    assert.equal((await (await request("/professores/ZTST002")).json()).cpf, null);
    assert.equal((await request("/professores/ZTST002", "DELETE")).status, 204);
    assert.equal((await request(`/leciona/${created.id_turma}/ZTST002`)).status, 404);
    assert.equal((await request(`/turmas/${created.id_turma}`, "PUT", { ...turma, numero: 9998 })).status, 200);
    assert.equal((await request(`/turmas/${created.id_turma}`, "DELETE")).status, 204);
    assert.equal((await request(`/turmas/${created.id_turma}`)).status, 404);
  } finally {
    server.close();
    server.closeAllConnections();
    await client.query("ROLLBACK");
    client.release();
    await pool.end();
  }
});

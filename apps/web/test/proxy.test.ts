import assert from "node:assert/strict";
import test from "node:test";
import { GET, PUT, DELETE } from "../src/app/api/proxy/[mode]/[...path]/route";

test("proxy repassa health da API sem prefixo de entidades", async context => {
  let destination = "";
  context.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    destination = String(input);
    return Response.json({ status: "ok", database: "mongodb" });
  });
  const response = await GET(new Request("http://localhost/api/proxy/nosql/health"), { params: Promise.resolve({ mode: "nosql", path: ["health"] }) });
  assert.equal(new URL(destination).pathname, "/health");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok", database: "mongodb" });
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("proxy preserva método, corpo e chave composta escapada", async context => {
  const body = JSON.stringify({ id_turma: 2, mat_professor: "P2" });
  context.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    assert.equal(new URL(String(input)).pathname, "/api/relacional/leciona/1/P%2F1");
    assert.equal(init?.method, "PUT");
    assert.equal(init?.body, body);
    return Response.json({ id_turma: 2, mat_professor: "P2" });
  });
  const response = await PUT(new Request("http://localhost/api/proxy/relacional/leciona/1/P%2F1", { method: "PUT", body }), { params: Promise.resolve({ mode: "relacional", path: ["leciona", "1", "P/1"] }) });
  assert.deepEqual(await response.json(), { id_turma: 2, mat_professor: "P2" });
});

test("proxy mantém DELETE204 sem inventar corpo JSON", async context => {
  context.mock.method(globalThis, "fetch", async () => new Response(null, { status: 204 }));
  const response = await DELETE(new Request("http://localhost/api/proxy/nosql/cursos/1", { method: "DELETE" }), { params: Promise.resolve({ mode: "nosql", path: ["cursos", "1"] }) });
  assert.equal(response.status, 204);
  assert.equal(await response.text(), "");
});

test("proxy rejeita entidades de outra parte sem acessar upstream", async context => {
  const fetchMock = context.mock.method(globalThis, "fetch", async () => { throw new Error("Não deveria executar."); });
  const response = await GET(new Request("http://localhost/api/proxy/relacional/cursos"), { params: Promise.resolve({ mode: "relacional", path: ["cursos"] }) });
  assert.equal(response.status, 404);
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("falha de rede vira erro503 padronizado sem revelar conexão", async context => {
  context.mock.method(globalThis, "fetch", async () => { throw new Error("sensitive upstream detail"); });
  const response = await GET(new Request("http://localhost/api/proxy/nosql/usuarios"), { params: Promise.resolve({ mode: "nosql", path: ["usuarios"] }) });
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.error.code, "SERVICE_UNAVAILABLE");
  assert.equal(JSON.stringify(body).includes("sensitive"), false);
});

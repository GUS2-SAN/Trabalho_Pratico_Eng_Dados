import assert from "node:assert/strict";
import test from "node:test";
import { GET, PUT, DELETE } from "../src/app/api/proxy/[mode]/[...path]/route";
import { mutationThenRefresh } from "../src/lib/api";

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

test("nomes herdados de Object não são modos válidos do proxy", async context => {
  const upstream = context.mock.method(globalThis, "fetch", async () => { throw new Error("Não deveria executar."); });
  for (const mode of ["constructor", "toString", "__proto__"]) {
    const response = await GET(new Request(`http://localhost/api/proxy/${mode}/usuarios`), { params: Promise.resolve({ mode, path: ["usuarios"] }) });
    assert.equal(response.status, 404);
    assert.equal((await response.json()).error.code, "NOT_FOUND");
  }
  assert.equal(upstream.mock.callCount(), 0);
});

test("URL de configuração inválida gera503 padronizado sem expor seu conteúdo", async context => {
  const original = process.env.RELATIONAL_API_URL;
  context.after(() => {
    if (original === undefined) delete process.env.RELATIONAL_API_URL;
    else process.env.RELATIONAL_API_URL = original;
  });
  process.env.RELATIONAL_API_URL = "configuração inválida e privada";
  const response = await GET(new Request("http://localhost/api/proxy/relacional/health"), { params: Promise.resolve({ mode: "relacional", path: ["health"] }) });
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.error.code, "SERVICE_UNAVAILABLE");
  assert.equal(JSON.stringify(body).includes("privada"), false);
});

test("falha na gravação não executa uma atualização da listagem", async () => {
  let refreshed = false;
  await assert.rejects(mutationThenRefresh(async () => { throw new Error("Chave duplicada."); }, async () => { refreshed = true; }), /Chave duplicada/);
  assert.equal(refreshed, false);
});

test("gravação confirmada com falha na leitura é distinguida de falha da mutação", async () => {
  let saved = false;
  const readError = await mutationThenRefresh(async () => { saved = true; }, async () => { throw new Error("API indisponível na leitura."); });
  assert.equal(saved, true);
  assert.equal(readError, "API indisponível na leitura.");
  assert.equal(await mutationThenRefresh(async () => {}, async () => { throw new Error(""); }), "Não foi possível atualizar a listagem.");
});

test("a conclusão da operação aguarda a atualização da listagem", async () => {
  const events: string[] = [];
  const result = await mutationThenRefresh(async () => { events.push("gravação"); }, async () => { await Promise.resolve(); events.push("leitura"); });
  events.push("conclusão");
  assert.equal(result, null);
  assert.deepEqual(events, ["gravação", "leitura", "conclusão"]);
});

test("proxy mantém todas as PKs em query no GET, PUT e DELETE de chave vazia", async context => {
  const upstream = context.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    assert.equal(url.pathname, "/api/relacional/leciona");
    assert.equal(url.searchParams.get("id_turma"), "1");
    assert.equal(url.searchParams.get("mat_professor"), "");
    return init?.method === "DELETE" ? new Response(null, { status: 204 }) : Response.json({ id_turma: 1, mat_professor: "" });
  });
  for (const [method, handler] of [["GET", GET], ["PUT", PUT], ["DELETE", DELETE]] as const) {
    const response = await handler(new Request("http://localhost/api/proxy/relacional/leciona?id_turma=1&mat_professor=", { method }), { params: Promise.resolve({ mode: "relacional", path: ["leciona"] }) });
    assert.equal(response.status, method === "DELETE" ? 204 : 200);
  }
  assert.equal(upstream.mock.callCount(), 3);
});

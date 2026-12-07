const allowed: Record<string, Set<string>> = {
  relacional: new Set(["health", "stats", "usuarios", "professores", "turmas", "leciona", "departamentos", "disciplinas", "semestres"]),
  nosql: new Set(["health", "stats", "usuarios", "estudantes", "cursos", "vinculos"]),
};
type Context = { params: Promise<{ mode: string; path: string[] }> };

async function forward(request: Request, context: Context): Promise<Response> {
  const { mode, path } = await context.params;
  if (!Object.hasOwn(allowed, mode) || !allowed[mode].has(path[0])) return Response.json({ error: { code: "NOT_FOUND", message: "Rota não encontrada." } }, { status: 404 });
  const base = mode === "relacional" ? process.env.RELATIONAL_API_URL ?? "http://localhost:3001" : process.env.NOSQL_API_URL ?? "http://localhost:3002";
  const suffix = path[0] === "health" ? "/health" : `/api/${mode}/${path.map(encodeURIComponent).join("/")}`;
  try {
    const url = new URL(`${base.replace(/\/$/, "")}${suffix}`);
    url.search = new URL(request.url).search;
    const upstream = await fetch(url, {
      method: request.method,
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: ["GET", "HEAD"].includes(request.method) ? undefined : await request.text(),
      signal: AbortSignal.timeout(15000),
      cache: "no-store",
      redirect: "error",
    });
    return new Response(upstream.status === 204 ? null : upstream.body, {
      status: upstream.status,
      headers: { "Content-Type": upstream.headers.get("content-type") ?? "application/json", "Cache-Control": "no-store" },
    });
  } catch {
    return Response.json({ error: { code: "SERVICE_UNAVAILABLE", message: `A API ${mode === "relacional" ? "PostgreSQL" : "MongoDB"} está indisponível. Verifique o serviço e sua configuração de conexão.` } }, { status: 503 });
  }
}

export const GET = forward;
export const POST = forward;
export const PUT = forward;
export const DELETE = forward;

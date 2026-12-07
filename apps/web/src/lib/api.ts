import type { Mode } from "./entities";

export async function request<T>(mode: Mode, path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api/proxy/${mode}/${path}`, {
    ...init,
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...init.headers },
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new Error(payload?.error?.message ?? `A operação falhou (HTTP ${response.status}).`);
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

// Uma falha na leitura posterior não desfaz uma gravação já confirmada pela API.
export async function mutationThenRefresh(mutation: () => Promise<unknown>, refresh: () => Promise<unknown>): Promise<string | null> {
  await mutation();
  try {
    await refresh();
    return null;
  } catch (cause) {
    return cause instanceof Error && cause.message.trim() ? cause.message : "Não foi possível atualizar a listagem.";
  }
}

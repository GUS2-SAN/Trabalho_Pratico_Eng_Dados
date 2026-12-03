"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { entities, type Mode } from "@/lib/entities";
import { request } from "@/lib/api";

type Health = Record<Mode, "loading" | "online" | "offline">;

export function Dashboard({ mode }: { mode: Mode }) {
  const [stats, setStats] = useState<Record<string, number> | null>(null);
  const [health, setHealth] = useState<Health>({ relacional: "loading", nosql: "loading" });
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    for (const source of ["relacional", "nosql"] as const) {
      request(source, "health", { signal: controller.signal }).then(() => setHealth(current => ({ ...current, [source]: "online" }))).catch(() => { if (!controller.signal.aborted) setHealth(current => ({ ...current, [source]: "offline" })); });
    }
    request<Record<string, number>>(mode, "stats", { signal: controller.signal }).then(setStats).catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Não foi possível obter as contagens."); });
    return () => controller.abort();
  }, [mode]);
  const list = entities[mode];

  return <>
    <div className="page-heading"><div><p className="eyebrow">{mode === "relacional" ? "Parte 1 · CRUD relacional" : "Parte 2 · Modelagem e CRUD NoSQL"}</p><h1>Dados que conectam<br className="desktop-break" /> a universidade.</h1><p>{mode === "relacional" ? "Explore o modelo relacional e demonstre as operações SQL com as restrições do schema oficial." : "Explore documentos, referências e restrições na representação MongoDB do modelo acadêmico."}</p></div><Link className="button primary" href={`/${mode}/usuarios`}>Explorar usuários</Link></div>
    {error && <div className="message error" role="alert">{error} As contagens serão exibidas quando a API estiver disponível.</div>}
    <div className="stats-grid">{list.map((entity, index) => <Link key={entity.key} href={`/${mode}/${entity.key}`} className="stat-card"><div className="stat-top"><span className="stat-title">{entity.title}</span><span className="stat-icon" aria-hidden="true">{["♙", "◇", "▤", "⊞"][index]}</span></div><div className="stat-number">{stats?.[entity.key]?.toLocaleString("pt-BR") ?? "—"}</div><div className="stat-caption">Registros na fonte selecionada</div></Link>)}</div>
    <div className="dashboard-columns"><section className="panel"><div className="panel-header"><h2>Entidades disponíveis</h2><span className="count-badge">{list.length} CRUDs</span></div>{list.map(entity => <Link key={entity.key} className="entity-card" href={`/${mode}/${entity.key}`}><div><strong>{entity.title}</strong><p>{entity.description}</p></div><span>Abrir CRUD</span></Link>)}</section><div className="status-stack"><section className="panel"><div className="panel-header"><h2>Status das fontes</h2></div><div className="panel-content">{(["relacional", "nosql"] as const).map(source => <div className="source-status" key={source}><div><strong>{source === "relacional" ? "PostgreSQL" : "MongoDB"}</strong><small>{source === "relacional" ? "Parte 1 · Relacional" : "Parte 2 · NoSQL"}</small></div><span className={`status-badge ${health[source]}`}>{health[source] === "loading" ? "Verificando…" : health[source]}</span></div>)}</div></section><aside className="info-card"><span className="section-kicker">Próxima etapa</span><h2>Da operação à análise</h2><p>A Parte 3 integra PostgreSQL, MongoDB e CSVs oficiais da UFS em um Data Warehouse com esquema estrela.</p><p style={{ marginTop: ".85rem" }}><Link href="/dw">Ver roteiro de integração</Link></p></aside></div></div>
  </>;
}

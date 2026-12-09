"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { entities, type Mode } from "@/lib/entities";
import { request } from "@/lib/api";

const icons: Record<string, string> = { dashboard: "▦", usuarios: "♙", professores: "◇", turmas: "▤", leciona: "⇄", estudantes: "♧", cursos: "▥", vinculos: "⊞" };

export function Shell({ mode, current, environmentLabel, children }: { mode: Mode; current: string; environmentLabel: string; children: ReactNode }) {
  const [status, setStatus] = useState<"loading" | "online" | "offline">("loading");
  const isWarehouse = current === "dw";
  useEffect(() => {
    if (isWarehouse) return;
    const controller = new AbortController();
    const check = () => request(mode, "health", { signal: controller.signal }).then(() => setStatus("online")).catch(() => { if (!controller.signal.aborted) setStatus("offline"); });
    void check();
    const timer = setInterval(check, 30000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [mode, isWarehouse]);
  const navigation = [{ key: "dashboard", title: "Dashboard" }, ...entities[mode]];

  return <div className="app" data-mode={mode}>
    <a className="skip-link" href="#main-content">Ir para o conteúdo</a>
    <aside className="sidebar" aria-label="Navegação principal">
      <Link href={`/${mode}`} className="brand" aria-label="UFS Engenharia de Dados, dashboard"><span className="brand-mark">UFS</span><div><span className="brand-title">Engenharia<br />de Dados</span><span className="brand-caption">Trabalho prático</span></div></Link>
      <p className="sidebar-label">Partes do trabalho</p>
      <div className="part-switch"><Link href="/relacional" className={`part-link ${mode === "relacional" && !isWarehouse ? "selected" : ""}`} aria-current={mode === "relacional" && !isWarehouse ? "true" : undefined}><strong>1</strong> PostgreSQL</Link><Link href="/nosql" className={`part-link ${mode === "nosql" && !isWarehouse ? "selected" : ""}`} aria-current={mode === "nosql" && !isWarehouse ? "true" : undefined}><strong>2</strong> MongoDB</Link><Link href="/dw" className={`part-link ${isWarehouse ? "selected" : ""}`} aria-current={isWarehouse ? "true" : undefined}><strong>3</strong> Integração / DW</Link></div>
      <p className="sidebar-label">{mode === "relacional" ? "Modelo relacional" : "Modelo de documentos"}</p>
      <nav className="navigation" aria-label={mode === "relacional" ? "Parte 1" : "Parte 2"}>{navigation.map(item => <Link key={item.key} className={`nav-link ${current === item.key ? "active" : ""}`} href={item.key === "dashboard" ? `/${mode}` : `/${mode}/${item.key}`} aria-current={current === item.key ? "page" : undefined}><span className="nav-icon" aria-hidden="true">{icons[item.key]}</span>{item.title}</Link>)}</nav>
      <div className="sidebar-footer"><strong>Universidade Federal de Sergipe</strong>CRUD · Modelagem · Integração<br />Engenharia de Dados</div>
    </aside>
    <div className="main-shell">
      <header className="topbar">
        <div><span className="topbar-title">Universidade Federal de Sergipe</span><span className="topbar-subtitle">Laboratório de dados acadêmicos</span></div>
        <div className="topbar-indicators">
          <span className="status-badge environment-badge">{environmentLabel}</span>
          <div className="database-pill">
            <span>{isWarehouse ? "Roteiro / DW" : mode === "relacional" ? "PostgreSQL / Relacional" : "MongoDB / NoSQL"}</span>
            {!isWarehouse && <span className={`status-badge ${status}`} role="status">{status === "loading" ? "Verificando…" : status}</span>}
          </div>
        </div>
      </header>
      <main className="main-content" id="main-content">{children}</main>
    </div>
  </div>;
}

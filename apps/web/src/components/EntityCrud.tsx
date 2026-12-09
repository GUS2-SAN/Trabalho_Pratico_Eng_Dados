"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { mutationThenRefresh, request } from "@/lib/api";
import { displayValue, entityPath, formValues, serializeForm, type Entity, type Mode, type Row, type Field } from "@/lib/entities";
import { Dialog } from "./Dialog";

type EditorState = { row: Row | null; values: Record<string, string> };
const deleteEffects: Record<string, string> = {
  usuarios: "Referências de professores e estudantes a este usuário serão definidas como nulas.",
  professores: "As associações em Leciona serão excluídas; as referências de chefia serão definidas como nulas.",
  turmas: "As associações em Leciona e as matrículas em Cursa serão excluídas pelo banco.",
  estudantes: "Os vínculos terão a matrícula definida como nula; os resultados acadêmicos dependentes serão excluídos. Planos existentes podem impedir a exclusão conforme a chave oficial.",
  cursos: "A referência ao curso nos vínculos será definida como nula.",
};

function labelForLookup(field: Field, row: Row): string {
  return field.lookupLabel?.(row) ?? String(row[field.lookupKey ?? "_id"]);
}

export function EntityCrud({ mode, entity }: { mode: Mode; entity: Entity }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [lookups, setLookups] = useState<Record<string, Row[]>>({});
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [loadingLookups, setLoadingLookups] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [refreshError, setRefreshError] = useState("");
  const [search, setSearch] = useState("");
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [editorError, setEditorError] = useState("");
  const [details, setDetails] = useState<Row | null>(null);
  const [deleting, setDeleting] = useState<Row | null>(null);

  const reload = useCallback(async (signal?: AbortSignal) => {
    const data = await request<Row[]>(mode, entity.key, { signal });
    setRows(data);
    setLoaded(true);
    setLoading(false);
  }, [mode, entity.key]);

  useEffect(() => {
    const controller = new AbortController();
    reload(controller.signal).catch(cause => {
      if (controller.signal.aborted) return;
      setError(cause instanceof Error ? cause.message : "Não foi possível carregar os registros.");
      setLoading(false);
    });
    return () => controller.abort();
  }, [reload]);

  async function openEditor(row: Row | null) {
    setEditorError("");
    setEditor({ row, values: formValues(entity, row) });
    const resources = [...new Set(entity.fields.flatMap(field => field.lookup ? [field.lookup] : []))];
    setLoadingLookups(resources.length > 0);
    try {
      const data = await Promise.all(resources.map(async key => [key, await request<Row[]>(mode, key)] as const));
      setLookups(Object.fromEntries(data));
    } catch (cause) {
      setEditorError(cause instanceof Error ? cause.message : "Falha ao carregar as opções de referência.");
    } finally {
      setLoadingLookups(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!editor) return;
    setBusy(true);
    setEditorError("");
    setError("");
    setSuccess("");
    setRefreshError("");
    try {
      const body = serializeForm(entity, editor.values, editor.row !== null, editor.row ?? undefined);
      const readError = await mutationThenRefresh(() => request(mode, editor.row ? entityPath(entity, editor.row) : entity.key, { method: editor.row ? "PUT" : "POST", body: JSON.stringify(body) }), reload);
      setEditor(null);
      setSuccess(`${entity.singular[0].toUpperCase()}${entity.singular.slice(1)} ${editor.row ? "atualizado" : "criado"} com sucesso.${readError ? "" : " A listagem foi recarregada."}`);
      if (readError) setRefreshError(`A gravação foi concluída, mas a listagem não pôde ser atualizada: ${readError} Use Atualizar para consultar o estado atual.`);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "A operação falhou.";
      setEditorError(message);
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  async function view(row: Row) {
    setBusy(true);
    setError("");
    try {
      setDetails(await request<Row>(mode, entityPath(entity, row)));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível consultar o registro.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    setError("");
    setSuccess("");
    setRefreshError("");
    try {
      const readError = await mutationThenRefresh(() => request(mode, entityPath(entity, deleting), { method: "DELETE" }), reload);
      setDeleting(null);
      setSuccess(`Registro excluído com sucesso.${readError ? "" : " A listagem foi recarregada."}`);
      if (readError) setRefreshError(`A exclusão foi concluída, mas a listagem não pôde ser atualizada: ${readError} Use Atualizar para consultar o estado atual.`);
    } catch (cause) {
      setDeleting(null);
      setError(cause instanceof Error ? cause.message : "Não foi possível excluir o registro.");
    } finally {
      setBusy(false);
    }
  }

  function input(field: Field) {
    if (!editor) return null;
    const common = {
      id: `field-${field.name}`, name: field.name, required: field.required && !field.allowEmpty,
      value: editor.values[field.name] ?? "", disabled: busy || loadingLookups,
      "aria-describedby": field.hint ? `hint-${field.name}` : undefined,
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setEditor(current => current ? { ...current, values: { ...current.values, [field.name]: event.target.value } } : current),
    };
    if (field.kind === "semester") {
      const periods = lookups.semestres ?? [];
      const selected = editor.values[field.name];
      return <select {...common}><option value="">Sem período informado</option>{selected && !periods.some(row => `${row.ano}|${row.semestre}` === selected) && <option value={selected}>{selected.replace("|", "/")} · valor atual</option>}{periods.map(row => <option key={`${row.ano}|${row.semestre}`} value={`${row.ano}|${row.semestre}`}>{String(row.ano)}/{String(row.semestre)}</option>)}</select>;
    }
    if (field.kind === "select") {
      const options = field.options?.map(value => ({ value: JSON.stringify(value), label: value })) ?? (lookups[field.lookup ?? ""] ?? []).map(row => ({ value: JSON.stringify(row[field.lookupKey ?? "_id"]), label: labelForLookup(field, row) }));
      const selected = editor.values[field.name];
      return <select {...common}><option value="">{field.required ? "Selecione uma opção" : "Não informado"}</option>{selected && !options.some(option => option.value === selected) && <option value={selected}>{selected} · valor atual</option>}{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select>;
    }
    return <input {...common} type={field.kind === "number" ? "number" : field.kind === "date" ? "date" : field.kind === "password" ? "password" : "text"} step={field.kind === "number" ? "any" : undefined} autoComplete={field.kind === "password" ? "new-password" : "off"} />;
  }

  const identifiers = new Set([...entity.keys, "cpf", "mat_professor", "mat_estudante", "cod_disc", "curso", "numero", "ano", "semestre"]);
  function cellClass(name: string) {
    if (identifiers.has(name) || entity.fields.some(field => field.name === name && field.kind === "number")) return "compact-cell";
    if (name === "nome" || name === "nome_professor") return "name-cell";
  }

  const filtered = rows.filter(row => entity.columns.some(column => displayValue(row[column.name], entity.fields.find(field => field.name === column.name)?.kind).toLocaleLowerCase("pt-BR").includes(search.toLocaleLowerCase("pt-BR"))));

  return <>
    <div className="page-heading"><div><p className="eyebrow">{mode === "relacional" ? "Parte 1 · PostgreSQL" : "Parte 2 · MongoDB"}</p><h1>{entity.title}</h1><p>{entity.description}</p></div><button className="button primary" type="button" onClick={() => void openEditor(null)} disabled={busy}>+ Adicionar {entity.singular}</button></div>
    {error && <div className="message error" role="alert">{error}</div>}
    {success && <div className="message success" role="status">{success}</div>}
    {refreshError && <div className="message error" role="alert">{refreshError}</div>}
    <section className="panel" aria-label={`Listagem de ${entity.title.toLowerCase()}`}>
      <div className="table-toolbar"><div><strong>Registros cadastrados</strong><span className="count-badge">{loaded ? rows.length : "—"}</span></div><div className="table-actions"><label className="search-label"><span className="sr-only">Pesquisar na listagem</span><input type="search" placeholder="Pesquisar registros…" value={search} onChange={event => setSearch(event.target.value)} /></label><button className="button secondary" type="button" disabled={loading || busy} onClick={() => { setLoading(true); setError(""); setRefreshError(""); void reload().catch(cause => { setError(cause.message); setLoading(false); }); }}>Atualizar</button></div></div>
      {loading ? <div className="empty-state" role="status"><span className="spinner" />Carregando registros…</div> : !loaded ? <div className="empty-state"><h2>Listagem indisponível</h2><p>Não foi possível consultar os registros. Verifique o status da API e tente atualizar a listagem.</p></div> : filtered.length === 0 ? <div className="empty-state"><div className="empty-symbol">∅</div><h2>{search ? "Nenhum resultado encontrado" : "Nenhum registro para exibir"}</h2><p>{search ? "Tente outro termo de pesquisa." : `Adicione ${entity.singular === "associação" ? "uma associação" : `um ${entity.singular}`} para começar a demonstração.`}</p></div> : <div className="table-scroll" tabIndex={0} role="region" aria-label={`Tabela de ${entity.title.toLowerCase()}`}>
        <table>
          <thead><tr>
            {entity.columns.map(column => <th scope="col" key={column.name} className={cellClass(column.name)}>{column.label}</th>)}
            <th scope="col" className="actions-column">Ações</th>
          </tr></thead>
          <tbody>{filtered.map(row => <tr key={entityPath(entity, row)}>
            {entity.columns.map(column => <td key={column.name} className={cellClass(column.name)}>{displayValue(row[column.name], entity.fields.find(field => field.name === column.name)?.kind)}</td>)}
            <td className="actions-column"><div className="row-actions">
              <button type="button" onClick={() => void view(row)} disabled={busy}>Visualizar</button>
              <button type="button" onClick={() => void openEditor(row)} disabled={busy}>Editar</button>
              <button type="button" className="danger-text" onClick={() => setDeleting(row)} disabled={busy}>Excluir</button>
            </div></td>
          </tr>)}</tbody>
        </table>
      </div>}
      <footer className="table-footer">{loaded ? `${filtered.length} de ${rows.length} registros` : loading ? "Aguardando a consulta dos registros…" : "Quantidade de registros indisponível"} <span>{entity.keys.length > 1 ? "Chave composta: turma + professor" : `Chave: ${entity.keys.join(", ")}`}</span></footer>
    </section>
    {editor && <Dialog title={`${editor.row ? "Editar" : "Adicionar"} ${entity.singular}`} busy={busy || loadingLookups} onClose={() => setEditor(null)}><form onSubmit={event => void save(event)}><p className="dialog-description">Campos com * não aceitam null. Textos vazios são permitidos quando previstos no esquema. Valores sem alteração são preservados; limpar um campo opcional envia null. Arrays também aceitam JSON.</p>{loadingLookups && <p role="status">Carregando opções dos relacionamentos…</p>}{editorError && <div className="message error" role="alert">{editorError}</div>}<div className="form-grid">{entity.fields.map(field => <div key={field.name} className={`form-field ${field.kind === "array" ? "wide" : ""}`}><label htmlFor={`field-${field.name}`}>{field.label}{field.required && <span aria-label="obrigatório"> *</span>}</label>{input(field)}{field.hint && <small id={`hint-${field.name}`}>{field.hint}</small>}</div>)}</div><footer className="dialog-actions"><button type="button" className="button secondary" disabled={busy || loadingLookups} onClick={() => setEditor(null)}>Cancelar</button><button type="submit" className="button primary" disabled={busy || loadingLookups}>{busy ? "Salvando…" : "Salvar registro"}</button></footer></form></Dialog>}
    {details && <Dialog title={`Detalhes de ${entity.singular}`} onClose={() => setDetails(null)}><dl className="detail-list">{Object.entries(details).filter(([key]) => !["senha", "__v"].includes(key)).map(([key, value]) => <div key={key}><dt>{entity.fields.find(field => field.name === key)?.label ?? entity.columns.find(column => column.name === key)?.label ?? key}</dt><dd>{displayValue(value, entity.fields.find(field => field.name === key)?.kind)}</dd></div>)}</dl><footer className="dialog-actions"><button className="button secondary" onClick={() => setDetails(null)}>Fechar</button></footer></Dialog>}
    {deleting && <Dialog title="Confirmar exclusão" busy={busy} onClose={() => setDeleting(null)}><p>Deseja excluir {entity.singular} <strong>{entity.keys.map(key => displayValue(deleting[key])).join(" / ")}</strong>?</p>{deleteEffects[entity.key] && <p className="muted">{deleteEffects[entity.key]}</p>}<footer className="dialog-actions"><button type="button" className="button secondary" disabled={busy} onClick={() => setDeleting(null)}>Cancelar</button><button type="button" className="button danger" disabled={busy} onClick={() => void remove()}>{busy ? "Excluindo…" : "Confirmar exclusão"}</button></footer></Dialog>}
  </>;
}

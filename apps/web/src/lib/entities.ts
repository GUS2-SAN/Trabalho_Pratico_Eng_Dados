export type Mode = "relacional" | "nosql";
export type Row = Record<string, unknown>;
export type Field = {
  name: string;
  label: string;
  kind?: "text" | "number" | "date" | "password" | "array" | "select" | "semester";
  required?: boolean;
  allowEmpty?: boolean;
  maxLength?: number;
  options?: readonly string[];
  lookup?: string;
  lookupKey?: string;
  lookupLabel?: (row: Row) => string;
  hint?: string;
};
export type Entity = {
  key: string;
  title: string;
  singular: string;
  description: string;
  keys: string[];
  columns: { name: string; label: string }[];
  fields: Field[];
};

const userFields: Field[] = [
  { name: "cpf", label: "CPF / chave numérica", required: true, hint: "Domínio oficial NUMERIC(13). A API normaliza a entrada numérica." },
  { name: "nome", label: "Nome", required: true, allowEmpty: true, maxLength: 100 },
  { name: "data_nascimento", label: "Data de nascimento", kind: "date" },
  { name: "email", label: "E-mails", kind: "array", hint: 'Use valores separados por vírgula ou um array JSON. Exemplo: ["a@ufs.br", null]. [] representa um array vazio.' },
  { name: "telefone", label: "Telefones", kind: "array", hint: 'Use valores separados por vírgula ou um array JSON. Exemplo: ["79999990000", ""]. Vazio representa null.' },
  { name: "login", label: "Login", maxLength: 45 },
  { name: "senha", label: "Senha", kind: "password", maxLength: 32, hint: "Ao editar, deixe vazio para preservar a senha." },
];

const userLookup: Pick<Field, "lookup" | "lookupKey" | "lookupLabel"> = {
  lookup: "usuarios", lookupKey: "cpf", lookupLabel: row => `${row.nome} · ${row.cpf}`,
};
const professor: Entity = {
  key: "professores", title: "Professores", singular: "professor", keys: ["mat_professor"],
  description: "Docentes, lotação e vínculo com o usuário acadêmico.",
  columns: [
    { name: "mat_professor", label: "Matrícula" }, { name: "nome", label: "Nome" },
    { name: "cpf", label: "CPF" }, { name: "nome_departamento", label: "Departamento" },
    { name: "formacao", label: "Formação" }, { name: "tipo_jornada_trabalho", label: "Jornada" },
    { name: "salario", label: "Salário" }, { name: "data_admissao", label: "Admissão" },
  ],
  fields: [
    { name: "mat_professor", label: "Matrícula", required: true, allowEmpty: true, maxLength: 7 },
    { name: "cpf", label: "Usuário", kind: "select", ...userLookup },
    { name: "departamento", label: "Departamento", kind: "select", lookup: "departamentos", lookupKey: "cod_depto", lookupLabel: row => `${row.nome} · ${row.cod_depto}` },
    { name: "formacao", label: "Formação", kind: "select", options: ["Graduação", "Especialização", "Mestrado", "Doutorado"] },
    { name: "data_admissao", label: "Data de admissão", kind: "date" },
    { name: "tipo_jornada_trabalho", label: "Jornada de trabalho", kind: "select", options: ["20h", "40h", "DE"] },
    { name: "salario", label: "Salário", kind: "number" },
  ],
};
const turma: Entity = {
  key: "turmas", title: "Turmas", singular: "turma", keys: ["id_turma"],
  description: "Ofertas de disciplinas por semestre e número de turma.",
  columns: [{ name: "id_turma", label: "ID" }, { name: "cod_disc", label: "Código" }, { name: "nome_disciplina", label: "Disciplina" }, { name: "numero", label: "Turma" }, { name: "ano", label: "Ano" }, { name: "semestre", label: "Semestre" }],
  fields: [
    { name: "id_turma", label: "ID da turma", kind: "number", hint: "Deixe vazio na criação para gerar automaticamente." },
    { name: "cod_disc", label: "Disciplina", kind: "select", required: true, lookup: "disciplinas", lookupKey: "cod_disc", lookupLabel: row => `${row.nome} · ${row.cod_disc}` },
    { name: "numero", label: "Número da turma", kind: "number" },
    { name: "_semestre", label: "Período acadêmico", kind: "semester", lookup: "semestres", hint: "Ano e semestre são enviados juntos, respeitando a chave composta." },
  ],
};
const leciona: Entity = {
  key: "leciona", title: "Leciona", singular: "associação", keys: ["id_turma", "mat_professor"],
  description: "Associações entre turmas e professores, identificadas pelas duas chaves.",
  columns: [{ name: "id_turma", label: "Turma" }, { name: "nome_disciplina", label: "Disciplina" }, { name: "numero", label: "Número" }, { name: "ano", label: "Ano" }, { name: "semestre", label: "Semestre" }, { name: "mat_professor", label: "Matrícula" }, { name: "nome_professor", label: "Professor" }],
  fields: [
    { name: "id_turma", label: "Turma", kind: "select", required: true, lookup: "turmas", lookupKey: "id_turma", lookupLabel: row => `${row.nome_disciplina ?? row.cod_disc} · turma ${row.numero ?? "—"} · ${row.ano ?? "—"}/${row.semestre ?? "—"} · #${row.id_turma}` },
    { name: "mat_professor", label: "Professor", kind: "select", required: true, lookup: "professores", lookupKey: "mat_professor", lookupLabel: row => `${row.nome ?? row.nome_usuario ?? "Sem usuário associado"} · ${row.mat_professor}` },
  ],
};
const estudante: Entity = {
  key: "estudantes", title: "Estudantes", singular: "estudante", keys: ["mat_estudante"],
  description: "Matrículas acadêmicas com referência ao usuário canônico.",
  columns: [{ name: "mat_estudante", label: "Matrícula" }, { name: "cpf", label: "CPF" }, { name: "mc", label: "MC" }, { name: "ano_ingresso", label: "Ano de ingresso" }],
  fields: [
    { name: "mat_estudante", label: "Matrícula", required: true, allowEmpty: true, maxLength: 7 },
    { name: "cpf", label: "Usuário", kind: "select", ...userLookup },
    { name: "mc", label: "MC", kind: "number", hint: "Respeita DECIMAL(2) do schema oficial; não há regra adicional de 0 a 10." },
    { name: "ano_ingresso", label: "Ano de ingresso", kind: "number" },
  ],
};
const curso: Entity = {
  key: "cursos", title: "Cursos", singular: "curso", keys: ["idcurso"],
  description: "Cursos, graus, turnos e campi da universidade.",
  columns: [{ name: "idcurso", label: "ID" }, { name: "nome", label: "Nome" }, { name: "grau", label: "Grau" }, { name: "turno", label: "Turno" }, { name: "campus", label: "Campus" }, { name: "nivel", label: "Nível" }],
  fields: [
    { name: "idcurso", label: "ID do curso", kind: "number", hint: "Deixe vazio na criação para gerar automaticamente." },
    { name: "nome", label: "Nome", required: true, allowEmpty: true, maxLength: 100 },
    { name: "grau", label: "Grau", kind: "select", options: ["Bacharelado", "Licenciatura Plena"] },
    { name: "turno", label: "Turno", kind: "select", required: true, options: ["Matutino", "Vespertino", "Noturno", "Turno Indefinido"] },
    { name: "campus", label: "Campus", maxLength: 100 },
    { name: "nivel", label: "Nível", kind: "select", options: ["Graduação", "Mestrado", "Doutorado", "Lato"] },
  ],
};
const vinculo: Entity = {
  key: "vinculos", title: "Vínculos", singular: "vínculo", keys: ["idvinculo"],
  description: "Relações entre estudantes e cursos, com datas e situação acadêmica.",
  columns: [{ name: "idvinculo", label: "ID" }, { name: "mat_estudante", label: "Estudante" }, { name: "curso", label: "Curso" }, { name: "data_entrada", label: "Entrada" }, { name: "status", label: "Situação" }, { name: "data_saida", label: "Saída" }],
  fields: [
    { name: "idvinculo", label: "ID do vínculo", kind: "number", hint: "Deixe vazio na criação para gerar automaticamente." },
    { name: "mat_estudante", label: "Estudante", kind: "select", lookup: "estudantes", lookupKey: "mat_estudante", lookupLabel: row => `${row.nome ?? row.mat_estudante} · ${row.mat_estudante}` },
    { name: "curso", label: "Curso", kind: "select", lookup: "cursos", lookupKey: "idcurso", lookupLabel: row => `${row.nome} · ${row.turno} · #${row.idcurso}` },
    { name: "data_entrada", label: "Data de entrada", kind: "date" },
    { name: "status", label: "Situação", kind: "select", options: ["Ativo", "Cancelada", "Formando", "Graduado"] },
    { name: "data_saida", label: "Data de saída", kind: "date" },
  ],
};
const usuario: Entity = {
  key: "usuarios", title: "Usuários", singular: "usuário", keys: ["cpf"],
  description: "Identidade e contatos dos usuários da universidade.",
  columns: [{ name: "cpf", label: "CPF" }, { name: "nome", label: "Nome" }, { name: "login", label: "Login" }, { name: "email", label: "E-mails" }, { name: "telefone", label: "Telefones" }],
  fields: userFields,
};

export const entities: Record<Mode, Entity[]> = {
  relacional: [usuario, professor, turma, leciona],
  nosql: [usuario, estudante, curso, vinculo],
};

export function entityPath(entity: Entity, row: Row): string {
  if (entity.keys.some(key => ["", ".", ".."].includes(String(row[key])))) {
    const query = new URLSearchParams(entity.keys.map(key => [key, String(row[key])]));
    return `${entity.key}?${query.toString()}`;
  }
  return `${entity.key}/${entity.keys.map(key => encodeURIComponent(String(row[key]))).join("/")}`;
}

export function formValues(entity: Entity, row: Row | null): Record<string, string> {
  return Object.fromEntries(entity.fields.map(field => {
    if (field.kind === "password") return [field.name, ""];
    if (field.kind === "semester") return [field.name, row?.ano == null && row?.semestre == null ? "" : `${row?.ano ?? ""}|${row?.semestre ?? ""}`];
    const value = row?.[field.name];
    if (field.kind === "select") return [field.name, value == null ? "" : JSON.stringify(value)];
    return [field.name, Array.isArray(value) ? JSON.stringify(value) : value == null ? "" : field.kind === "date" ? String(value).slice(0, 10) : String(value)];
  }));
}

const numericKeys = new Set(["id_turma", "idcurso", "idvinculo", "curso"]);
export function serializeForm(entity: Entity, values: Record<string, string>, editing: boolean, original?: Row): Row {
  const body: Row = {};
  const initial = original ? formValues(entity, original) : null;
  for (const field of entity.fields) {
    const value = values[field.name] ?? "";
    if (field.maxLength !== undefined && Array.from(value).length > field.maxLength) {
      throw new Error(`${field.label}: informe no máximo ${field.maxLength} caracteres.`);
    }
    if (field.kind === "password" && editing && !value) {
      continue;
    } else if (editing && original && initial && value === initial[field.name] && Object.hasOwn(original, field.name) && field.kind !== "date") {
      body[field.name] = original[field.name];
    } else if (field.kind === "select") {
      if (value === "") {
        body[field.name] = null;
      } else {
        let selected = value;
        if (value.startsWith('"')) {
          try { selected = JSON.parse(value) as string; }
          catch { throw new Error(`${field.label}: selecione uma opção válida.`); }
        }
        body[field.name] = numericKeys.has(field.name) ? Number(selected) : selected;
      }
    } else if (field.kind === "semester") {
      const [ano, semestre] = value.split("|");
      body.ano = ano ? Number(ano) : null;
      body.semestre = semestre ? Number(semestre) : null;
    } else if (!editing && ["id_turma", "idcurso", "idvinculo"].includes(field.name) && value === "") {
      continue;
    } else if (field.kind === "array") {
      if (value === "") {
        body[field.name] = null;
      } else if (value.trimStart().startsWith("[")) {
        let parsed: unknown;
        try { parsed = JSON.parse(value); } catch { throw new Error(`${field.label}: informe um array JSON válido.`); }
        if (!Array.isArray(parsed) || parsed.some(item => item !== null && typeof item !== "string")) {
          throw new Error(`${field.label}: o array aceita somente textos e null.`);
        }
        body[field.name] = parsed;
      } else {
        body[field.name] = value.split(",").map(item => item.trim()).filter(Boolean);
      }
    } else if (field.name === "salario") {
      body[field.name] = value === "" ? null : value;
    } else if (field.kind === "number" || numericKeys.has(field.name)) {
      body[field.name] = value === "" ? null : Number(value);
    } else {
      body[field.name] = value === "" && !field.required ? null : value;
    }
  }
  return body;
}

export function displayValue(value: unknown, kind?: Field["kind"]): string {
  if (value == null) return "—";
  if (Array.isArray(value)) return JSON.stringify(value);
  if (kind === "date" && typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

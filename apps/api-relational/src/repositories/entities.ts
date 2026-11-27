export type EntityName = "usuarios" | "professores" | "turmas" | "leciona";
export type Entity = {
  table: string;
  alias: string;
  keys: string[];
  columns: string[];
  select: string;
  order: string;
  generated?: string;
  returning: string;
};

export const entities: Record<EntityName, Entity> = {
  usuarios: {
    table: "usuario", alias: "u", keys: ["cpf"],
    columns: ["cpf", "nome", "data_nascimento", "email", "telefone", "login", "senha"],
    select: "SELECT u.cpf, u.nome, u.data_nascimento, u.email, u.telefone, u.login FROM universidade.usuario u",
    order: "u.nome, u.cpf",
    returning: "cpf, nome, data_nascimento, email, telefone, login",
  },
  professores: {
    table: "professor", alias: "p", keys: ["mat_professor"],
    columns: ["mat_professor", "cpf", "departamento", "formacao", "data_admissao", "tipo_jornada_trabalho", "salario"],
    select: `SELECT p.*, u.nome, d.nome AS nome_departamento
      FROM universidade.professor p
      LEFT JOIN universidade.usuario u ON u.cpf = p.cpf
      LEFT JOIN universidade.departamento d ON d.cod_depto = p.departamento`,
    order: "p.mat_professor", returning: "*",
  },
  turmas: {
    table: "turma", alias: "t", keys: ["id_turma"],
    columns: ["id_turma", "cod_disc", "numero", "ano", "semestre"], generated: "id_turma",
    select: `SELECT t.*, d.nome AS nome_disciplina FROM universidade.turma t
      JOIN universidade.disciplina d ON d.cod_disc = t.cod_disc`,
    order: "t.ano DESC NULLS LAST, t.semestre DESC NULLS LAST, t.id_turma", returning: "*",
  },
  leciona: {
    table: "leciona", alias: "l", keys: ["id_turma", "mat_professor"],
    columns: ["id_turma", "mat_professor"],
    select: `SELECT l.id_turma, l.mat_professor, t.cod_disc, d.nome AS disciplina, d.nome AS nome_disciplina,
      t.numero, t.ano, t.semestre, u.nome AS nome_professor
      FROM universidade.leciona l
      JOIN universidade.turma t ON t.id_turma = l.id_turma
      JOIN universidade.disciplina d ON d.cod_disc = t.cod_disc
      JOIN universidade.professor p ON p.mat_professor = l.mat_professor
      LEFT JOIN universidade.usuario u ON u.cpf = p.cpf`,
    order: "l.id_turma, l.mat_professor", returning: "*",
  },
};

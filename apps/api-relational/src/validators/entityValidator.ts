import { ApiError } from "../errors/ApiError.js";
import { entities, type EntityName } from "../repositories/entities.js";
import { FORMACOES, JORNADAS } from "@ufs/shared";

type Parser = (value: unknown, field: string) => unknown;
function invalid(field: string, message: string): never {
  throw new ApiError(422, "VALIDATION_ERROR", `${field}: ${message}`);
}

const text = (maximum: number): Parser => (value, field) => {
  if (typeof value !== "string") invalid(field, "informe um texto.");
  if ([...value].length > maximum) invalid(field, `o limite é ${maximum} caracteres.`);
  return value;
};

const integer = (minimum: number, maximum: number): Parser => (value, field) => {
  if ((typeof value !== "string" && typeof value !== "number") || String(value).trim() === ""
    || !/^-?\d+$/.test(String(value)) || !Number.isInteger(Number(value))
    || Number(value) < minimum || Number(value) > maximum) invalid(field, "informe um inteiro dentro do intervalo do tipo SQL.");
  return Number(value);
};

const int32 = integer(-2147483648, 2147483647);
const int16 = integer(-32768, 32767);

const cpf: Parser = (value, field) => {
  if ((typeof value !== "string" && typeof value !== "number") || !/^-?\d{1,13}$/.test(String(value))) {
    invalid(field, "informe um número inteiro com até 13 dígitos, conforme NUMERIC(13).");
  }
  return BigInt(String(value)).toString();
};

const finiteNumber: Parser = (value, field) => {
  if ((typeof value !== "number" && typeof value !== "string") || String(value).trim() === "" || !Number.isFinite(Number(value))) {
    invalid(field, "informe um número finito.");
  }
  return Number(value);
};

const date: Parser = (value, field) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) invalid(field, "use YYYY-MM-DD.");
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== value) invalid(field, "a data não existe.");
  return value;
};

const strings: Parser = (value, field) => {
  if (!Array.isArray(value) || value.some(item => item !== null && typeof item !== "string")) invalid(field, "informe um array de textos (elementos NULL são aceitos pelo SQL).");
  return value;
};

const enumeration = (allowed: readonly string[]): Parser => (value, field) => {
  if (typeof value !== "string" || !allowed.includes(value)) invalid(field, `valores permitidos: ${allowed.join(", ")}.`);
  return value;
};

const parsers: Record<EntityName, Record<string, Parser>> = {
  usuarios: { cpf, nome: text(100), data_nascimento: date, email: strings, telefone: strings, login: text(45), senha: text(32) },
  professores: {
    mat_professor: text(7), cpf, departamento: text(5),
    formacao: enumeration(FORMACOES),
    data_admissao: date, tipo_jornada_trabalho: enumeration(JORNADAS), salario: finiteNumber,
  },
  turmas: { id_turma: int32, cod_disc: text(8), numero: int32, ano: int16, semestre: int16 },
  leciona: { id_turma: int32, mat_professor: text(7) },
};

const notNull: Record<EntityName, string[]> = {
  usuarios: ["cpf", "nome"], professores: ["mat_professor"], turmas: ["id_turma", "cod_disc"], leciona: ["id_turma", "mat_professor"],
};

export function validateKeys(entityName: EntityName, values: unknown[]): unknown[] {
  const keys = entities[entityName].keys;
  return keys.map((key, index) => parsers[entityName][key](values[index], key));
}

export function validateEntity(entityName: EntityName, body: unknown, previousKeys?: unknown[]) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) throw new ApiError(400, "INVALID_BODY", "Informe um objeto JSON.");
  const values = body as Record<string, unknown>;
  const entity = entities[entityName];
  const unknownFields = Object.keys(values).filter(key => !entity.columns.includes(key));
  if (unknownFields.length) invalid(unknownFields.join(", "), "campo não reconhecido.");
  const result: Record<string, unknown> = {};
  for (const column of entity.columns) {
    const oldKey = previousKeys?.[entity.keys.indexOf(column)];
    const value = Object.hasOwn(values, column) ? values[column] : oldKey;
    if (value === undefined && column === entity.generated && !previousKeys) continue;
    // Senha é somente escrita; omiti-la em uma edição preserva o valor atual.
    if (column === "senha" && previousKeys && value === undefined) continue;
    if (value === null || value === undefined) {
      if (notNull[entityName].includes(column)) invalid(column, "campo obrigatório (NOT NULL).");
      result[column] = null;
    } else result[column] = parsers[entityName][column](value, column);
  }
  return result;
}

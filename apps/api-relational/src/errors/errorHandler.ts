import type { ErrorRequestHandler } from "express";
import { ApiError } from "./ApiError.js";

type DatabaseError = { code?: string; constraint?: string; type?: string; status?: number };

export function translateError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof URIError) return new ApiError(400, "INVALID_URL", "A URL contém uma codificação inválida.");
  const database = error as DatabaseError;
  switch (database.code) {
    case "23505":
      return new ApiError(409, "UNIQUE_VIOLATION", database.constraint === "uq_turma"
        ? "Já existe uma turma com esta disciplina, número, ano e semestre."
        : "Já existe um registro com esta chave ou valor exclusivo.");
    case "23503": {
      const messages: Record<string, string> = {
        fk_usuario: "O usuário informado não existe.",
        fk_alocacao: "O departamento informado não existe.",
        fk_disciplina: "A disciplina informada não existe.",
        fk_semestre: "O par ano e semestre informado não existe.",
        fk_professor: "O professor informado não existe.",
        fk_turma: "A turma informada não existe.",
      };
      return new ApiError(422, "FOREIGN_KEY_VIOLATION", messages[database.constraint ?? ""]
        ?? "A operação viola uma referência entre registros.");
    }
    case "23502": return new ApiError(422, "NOT_NULL_VIOLATION", "Um campo obrigatório não foi informado.");
    case "23514": return new ApiError(422, "CHECK_VIOLATION", "O valor não respeita uma restrição do banco.");
    case "22001": return new ApiError(422, "VALUE_TOO_LONG", "Um texto excedeu o tamanho definido no schema oficial.");
    case "22P02": case "22003": case "22007": case "22008": case "22021":
      return new ApiError(422, "INVALID_VALUE", "Um valor não corresponde ao tipo ou domínio definido no banco.");
    case "ECONNREFUSED": case "ENOTFOUND": case "ETIMEDOUT": case "57P01": case "53300":
      return new ApiError(503, "DATABASE_UNAVAILABLE", "O PostgreSQL está indisponível.");
  }
  if (database.code?.startsWith("08")) return new ApiError(503, "DATABASE_UNAVAILABLE", "O PostgreSQL está indisponível.");
  if (database.type === "entity.parse.failed") return new ApiError(400, "INVALID_JSON", "O corpo da requisição não contém JSON válido.");
  if (database.type === "charset.unsupported" || database.type === "encoding.unsupported") {
    return new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "O charset ou a codificação do corpo não é suportado.");
  }
  if (database.status === 413) return new ApiError(413, "PAYLOAD_TOO_LARGE", "O corpo da requisição excede o limite permitido.");
  return new ApiError(500, "INTERNAL_ERROR", "Não foi possível concluir a operação.");
}

export const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
  const translated = translateError(error);
  // Não registrar corpo, SQL, URI ou senha; a resposta também não expõe detalhes do driver.
  if (translated.status === 500) console.error("API relacional: falha interna.");
  response.status(translated.status).json({ error: { code: translated.code, message: translated.message } });
};

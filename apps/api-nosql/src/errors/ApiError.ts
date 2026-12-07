import type { ErrorRequestHandler } from 'express';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

export const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
  if (error instanceof ApiError) { res.status(error.status).json({ error: { code: error.code, message: error.message } }); return; }
  if (error instanceof URIError) { res.status(400).json({ error: { code: 'INVALID_URL', message: 'A URL contém uma codificação inválida.' } }); return; }
  const e = error as { code?: number; name?: string; type?: string; errors?: unknown };
  if (e.type === 'charset.unsupported' || e.type === 'encoding.unsupported') { res.status(415).json({ error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'O charset ou a codificação do corpo não é suportado.' } }); return; }
  if (e.type === 'entity.too.large') { res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'O corpo da requisição excede o limite permitido.' } }); return; }
  const invalidJson = e.type === 'entity.parse.failed';
  const duplicate = e.code === 11000;
  const invalid = e.code === 121 || e.name === 'ValidationError' || e.name === 'CastError' || invalidJson;
  const unavailable = /Selection|Network|NotConnected|Topology|ServerClosed/.test(e.name ?? '');
  const status = duplicate ? 409 : invalidJson ? 400 : invalid ? 422 : unavailable ? 503 : 500;
  res.status(status).json({ error: {
    code: duplicate ? 'UNIQUE_VIOLATION' : invalid ? 'VALIDATION_ERROR' : unavailable ? 'DATABASE_UNAVAILABLE' : 'INTERNAL_ERROR',
    message: duplicate ? 'Já existe um registro com essa chave ou combinação única.' : invalid ? 'Os dados não atendem aos tipos, campos obrigatórios ou domínios do banco.' : unavailable ? 'MongoDB indisponível. Confira a conexão e tente novamente.' : 'Não foi possível concluir a operação.'
  } });
};

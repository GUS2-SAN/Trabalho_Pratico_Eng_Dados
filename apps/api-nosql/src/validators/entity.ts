import { ApiError } from '../errors/ApiError.js';
import { definitions, domains, models, type EntityData, type EntityName } from '../models/entities.js';
import { normalizeCpf } from '@ufs/shared';

function invalid(message: string): never { throw new ApiError(422,'VALIDATION_ERROR',message); }
export function cpf(value: unknown): string {
  try { return normalizeCpf(value); }
  catch { return invalid('CPF deve ser numérico e caber em NUMERIC(13) após o arredondamento.'); }
}
export function keyValue(entity: EntityName, value: unknown): string | number {
  if (entity === 'usuarios') return cpf(value);
  if (entity === 'estudantes') { if (typeof value !== 'string' || [...value].length > 7) invalid('Matrícula deve ter no máximo 7 caracteres.'); return value; }
  if (typeof value !== 'string' && typeof value !== 'number') invalid('Identificador deve ser um inteiro de 32 bits.');
  if (typeof value === 'string' && !/^[+-]?\d+$/.test(value)) invalid('Identificador deve ser um inteiro de 32 bits.');
  const numeric = Number(value);
  if (value === '' || value === null || value === undefined || !Number.isInteger(numeric) || numeric < -2147483648 || numeric > 2147483647) invalid('Identificador deve ser um inteiro de 32 bits.');
  return numeric;
}
export async function validate(entity: EntityName, input: unknown, existing?: EntityData): Promise<EntityData> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ApiError(400,'INVALID_BODY','Envie um objeto JSON.');
  const source = input as EntityData;
  const definition = definitions[entity];
  if (Object.keys(source).some(key => !(definition.fields as readonly string[]).includes(key))) throw new ApiError(400,'UNKNOWN_FIELD','O corpo contém um campo desconhecido.');
  const data: EntityData = {};
  for (const field of definition.fields) data[field] = source[field] ?? null;
  if (existing && !Object.hasOwn(source,definition.key)) data[definition.key] = existing[definition.key];
  if (entity === 'usuarios' && existing && !Object.hasOwn(source,'senha')) data.senha = existing.senha;
  if ((entity === 'cursos' || entity === 'vinculos') && data[definition.key] !== null && typeof data[definition.key] !== 'number') invalid(`${definition.key} deve ser um inteiro JSON.`);
  if (data[definition.key] !== null) data[definition.key] = keyValue(entity,data[definition.key]);
  if (data.cpf !== null && data.cpf !== undefined) data.cpf = cpf(data.cpf);
  for (const field of definition.fields) {
    const value = data[field];
    if (value === null) continue;
    if (typeof value === 'string' && value.includes('\0')) invalid(`${field} não pode conter o caractere nulo.`);
    if (['nome','login','senha','campus','mat_estudante','grau','turno','nivel','status'].includes(field) && typeof value !== 'string') invalid(`${field} deve ser texto.`);
    if (['idcurso','idvinculo','curso','ano_ingresso'].includes(field) && (typeof value !== 'number' || !Number.isInteger(value) || value < -2147483648 || value > 2147483647)) invalid(`${field} deve ser um inteiro de 32 bits.`);
    if (['email','telefone'].includes(field) && (!Array.isArray(value) || value.some(item => item !== null && (typeof item !== 'string' || item.includes('\0'))))) invalid(`${field} deve ser um array de textos sem caractere nulo, ou null.`);
    if (field === 'mat_estudante' && (typeof value !== 'string' || [...value].length > 7)) invalid('Matrícula deve ter no máximo 7 caracteres.');
    if (field === 'mc') {
      if (typeof value !== 'number' || !Number.isFinite(value)) invalid('MC deve ser numérico.');
      const rounded = Math.sign(value) * Math.round(Math.abs(value));
      if (Math.abs(rounded) > 99) invalid('MC não cabe no DECIMAL(2) oficial.');
      data.mc = rounded;
    }
    if (['data_nascimento','data_entrada','data_saida'].includes(field)) {
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) invalid(`${field} deve usar YYYY-MM-DD.`);
      if (value.startsWith('0000-')) invalid(`${field} não pode usar ano zero no formato YYYY-MM-DD.`);
      const date = new Date(`${value}T00:00:00.000Z`);
      if (Number.isNaN(date.getTime()) || date.toISOString().slice(0,10) !== value) invalid(`${field} contém uma data inválida.`);
      data[field] = date;
    }
    if (Object.hasOwn(domains,field) && !(domains[field as keyof typeof domains] as string[]).includes(String(value))) invalid(`${field} não pertence ao enum oficial.`);
  }
  // SERIAL gerado no serviço antes da validação Mongoose.
  const doc = new models[entity](data);
  await doc.validate();
  const validated = doc.toObject() as EntityData;
  delete validated._id;
  return validated;
}

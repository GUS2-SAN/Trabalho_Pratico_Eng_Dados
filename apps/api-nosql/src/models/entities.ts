import mongoose, { Schema } from 'mongoose';
import { GRAUS, TURNOS, NIVEIS, STATUS_ESTUDANTE } from '@ufs/shared';

// SQL NOT NULL permits an empty VARCHAR. Do not silently add a non-empty rule.
Schema.Types.String.checkRequired((value: unknown) => typeof value === 'string');

export type EntityName = 'usuarios' | 'estudantes' | 'cursos' | 'vinculos';
export type EntityData = Record<string, unknown>;
export const definitions = {
  usuarios: { key: 'cpf', fields: ['cpf','nome','data_nascimento','email','telefone','login','senha'] },
  estudantes: { key: 'mat_estudante', fields: ['mat_estudante','cpf','mc','ano_ingresso'] },
  cursos: { key: 'idcurso', fields: ['idcurso','nome','grau','turno','campus','nivel'] },
  vinculos: { key: 'idvinculo', fields: ['idvinculo','mat_estudante','curso','data_entrada','status','data_saida'] }
} as const;
export const domains = {
  grau: [...GRAUS],
  turno: [...TURNOS],
  nivel: [...NIVEIS],
  status: [...STATUS_ESTUDANTE]
};
const text = (max: number) => ({ type: String, maxlength: max, default: null });
const options = { strict: 'throw', versionKey: false, autoIndex: false } as const;
const schemas = {
  usuarios: new Schema({ cpf: { type: String, required: true }, nome: { type: String, required: true, maxlength: 100 }, data_nascimento: { type: Date, default: null }, email: { type: [String], default: null }, telefone: { type: [String], default: null }, login: text(45), senha: text(32) }, options),
  estudantes: new Schema({ mat_estudante: { type: String, required: true, maxlength: 7 }, cpf: text(14), mc: { type: Number, default: null }, ano_ingresso: { type: Number, default: null } }, options),
  cursos: new Schema({ idcurso: { type: Number, required: true }, nome: { type: String, required: true, maxlength: 100 }, grau: { type: String, enum: [...domains.grau,null], default: null }, turno: { type: String, required: true, enum: domains.turno }, campus: text(100), nivel: { type: String, enum: [...domains.nivel,null], default: null } }, options),
  vinculos: new Schema({ idvinculo: { type: Number, required: true }, mat_estudante: text(7), curso: { type: Number, default: null }, data_entrada: { type: Date, default: null }, status: { type: String, enum: [...domains.status,null], default: null }, data_saida: { type: Date, default: null } }, options)
};
export const models = Object.fromEntries(Object.entries(schemas).map(([name,schema]) => [name,mongoose.model(`Ufs_${name}`,schema,name)]));

export function present(data: EntityData): EntityData {
  return Object.fromEntries(Object.entries(data).filter(([key]) => !['_id','__v','senha'].includes(key)).map(([key,value]) => [key,value instanceof Date ? value.toISOString().slice(0,10) : value]));
}

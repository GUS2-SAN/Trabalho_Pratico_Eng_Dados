import { database, mutate } from '../database/connection.js';
import { ApiError } from '../errors/ApiError.js';
import { definitions, present } from '../models/entities.js';
import { repository } from '../repositories/entityRepository.js';
import { keyValue, validate } from '../validators/entity.js';
export async function checkReferences(entity, data, session) {
    const refs = entity === 'estudantes' ? [['cpf', 'usuarios', 'cpf']] : entity === 'vinculos' ? [['mat_estudante', 'estudantes', 'mat_estudante'], ['curso', 'cursos', 'idcurso']] : [];
    for (const [field, collection, key] of refs) {
        if (data[field] === null || data[field] === undefined)
            continue;
        if (!await database().collection(collection).findOne({ [key]: data[field] }, { session, projection: { _id: 1 } }))
            throw new ApiError(422, 'FOREIGN_KEY_VIOLATION', `A referência ${field} não existe em ${collection}.`);
    }
}
async function cascade(entity, old, value, session) {
    const db = database();
    if (entity === 'usuarios') {
        await db.collection('estudantes').updateMany({ cpf: old }, { $set: { cpf: value } }, { session });
        await db.collection('professores').updateMany({ cpf: old }, { $set: { cpf: value } }, { session });
    }
    if (entity === 'cursos')
        await db.collection('vinculos').updateMany({ curso: old }, { $set: { curso: value } }, { session });
    if (entity === 'estudantes') {
        if (value === null && await db.collection('planos').findOne({ mat_estudante: old }, { session }))
            throw new ApiError(409, 'NOT_NULL_VIOLATION', 'Este estudante possui um plano: o SET NULL da FK conflita com a chave primária do plano, como no schema oficial.');
        await db.collection('vinculos').updateMany({ mat_estudante: old }, { $set: { mat_estudante: value } }, { session });
        if (value === null)
            await db.collection('turmas').updateMany({ 'matriculas.mat_estudante': old }, { $pull: { matriculas: { mat_estudante: old } } }, { session });
        else {
            await db.collection('turmas').updateMany({ 'matriculas.mat_estudante': old }, { $set: { 'matriculas.$[student].mat_estudante': value } }, { session, arrayFilters: [{ 'student.mat_estudante': old }] });
            await db.collection('planos').updateMany({ mat_estudante: old }, { $set: { mat_estudante: value } }, { session });
        }
    }
}
export const service = {
    async list(entity) { return (await repository.list(entity)).map(present); },
    async get(entity, id) {
        const data = await repository.get(entity, keyValue(entity, id));
        if (!data)
            throw new ApiError(404, 'NOT_FOUND', 'Registro não encontrado.');
        return present(data);
    },
    async create(entity, body) {
        return mutate(async (session) => {
            const input = body && typeof body === 'object' && !Array.isArray(body) ? { ...body } : body;
            if ((entity === 'cursos' || entity === 'vinculos') && input && typeof input === 'object' && !Object.hasOwn(input, definitions[entity].key))
                input[definitions[entity].key] = await repository.next(entity, session);
            const data = await validate(entity, input);
            await checkReferences(entity, data, session);
            const result = await repository.insert(entity, data, session);
            // Valores explícitos também avançam o contador para evitar colisões futuras.
            if (entity === 'cursos' || entity === 'vinculos')
                await database().collection('counters').updateOne({ _id: entity }, { $max: { value: Number(data[definitions[entity].key]) } }, { upsert: true, session });
            return present(result);
        });
    },
    async update(entity, id, body) {
        return mutate(async (session) => {
            const oldKey = keyValue(entity, id);
            const existing = await repository.get(entity, oldKey, session);
            if (!existing)
                throw new ApiError(404, 'NOT_FOUND', 'Registro não encontrado.');
            const data = await validate(entity, body, existing);
            await checkReferences(entity, data, session);
            const newKey = data[definitions[entity].key];
            if (newKey !== oldKey && await repository.get(entity, newKey, session))
                throw new ApiError(409, 'UNIQUE_VIOLATION', 'A nova chave já está em uso.');
            // Replace primeiro valida todos os índices antes de modificar dependências.
            await repository.replace(entity, oldKey, data, session);
            if (newKey !== oldKey)
                await cascade(entity, oldKey, newKey, session);
            if (entity === 'cursos' || entity === 'vinculos')
                await database().collection('counters').updateOne({ _id: entity }, { $max: { value: Number(newKey) } }, { upsert: true, session });
            return present(data);
        });
    },
    async remove(entity, id) {
        return mutate(async (session) => {
            const key = keyValue(entity, id);
            if (!await repository.get(entity, key, session))
                throw new ApiError(404, 'NOT_FOUND', 'Registro não encontrado.');
            await cascade(entity, key, null, session);
            await repository.remove(entity, key, session);
        });
    }
};

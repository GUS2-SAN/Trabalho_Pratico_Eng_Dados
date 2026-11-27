import { database } from '../database/connection.js';
import { definitions } from '../models/entities.js';
export const repository = {
    async list(entity) { return database().collection(entity).find({}).sort({ [definitions[entity].key]: 1 }).toArray(); },
    async get(entity, key, session) { return database().collection(entity).findOne({ [definitions[entity].key]: key }, { session }); },
    async insert(entity, data, session) { await database().collection(entity).insertOne(data, { session }); return data; },
    async replace(entity, key, data, session) { await database().collection(entity).replaceOne({ [definitions[entity].key]: key }, data, { session }); return data; },
    async remove(entity, key, session) { return database().collection(entity).deleteOne({ [definitions[entity].key]: key }, { session }); },
    async next(entity, session) {
        const result = await database().collection('counters').findOneAndUpdate({ _id: entity }, { $inc: { value: 1 } }, { upsert: true, returnDocument: 'after', session });
        return Number(result.value);
    }
};

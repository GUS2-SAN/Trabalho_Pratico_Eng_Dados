import type { ClientSession } from 'mongoose';
import { database } from '../database/connection.js';
import { definitions, type EntityData, type EntityName } from '../models/entities.js';

export const repository = {
  async list(entity: EntityName) { return database().collection(entity).find({}).sort({ [definitions[entity].key]: 1 }).toArray(); },
  async get(entity: EntityName, key: string | number, session?: ClientSession) { return database().collection(entity).findOne({ [definitions[entity].key]: key },{ session }); },
  async insert(entity: EntityName, data: EntityData, session?: ClientSession) { await database().collection(entity).insertOne(data,{ session }); return data; },
  async replace(entity: EntityName, key: string | number, data: EntityData, session?: ClientSession) { await database().collection(entity).replaceOne({ [definitions[entity].key]: key },data,{ session }); return data; },
  async remove(entity: EntityName, key: string | number, session?: ClientSession) { return database().collection(entity).deleteOne({ [definitions[entity].key]: key },{ session }); },
  async next(entity: 'cursos' | 'vinculos', session?: ClientSession) {
    const result = await database().collection('counters').findOneAndUpdate({ _id: entity } as never,{ $inc: { value: 1 } },{ upsert: true, returnDocument: 'after', session });
    return Number(result!.value);
  }
};

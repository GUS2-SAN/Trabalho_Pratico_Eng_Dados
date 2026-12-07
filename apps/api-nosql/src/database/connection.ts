import mongoose from 'mongoose';
import { ApiError } from '../errors/ApiError.js';
import type { ClientSession } from 'mongoose';

mongoose.set('bufferCommands',false);
export let supportsTransactions = false;
export function transactionMode(value: unknown = process.env.MONGO_TRANSACTIONS ?? 'auto'): 'auto' | 'required' | 'off' {
  if (value !== 'auto' && value !== 'required' && value !== 'off') throw new Error('MONGO_TRANSACTIONS deve ser auto, required ou off.');
  return value;
}
export async function connectDatabase() {
  const mode = transactionMode();
  supportsTransactions = false;
  if (!process.env.MONGO_URI) throw new Error('Configure MONGO_URI no arquivo .env.');
  await mongoose.connect(process.env.MONGO_URI,{ serverSelectionTimeoutMS: 5000, autoIndex: false });
  const hello = await mongoose.connection.db!.admin().command({ hello: 1 });
  supportsTransactions = mode !== 'off' && (Boolean(hello.setName) || hello.msg === 'isdbgrid');
  if (mode === 'required' && !supportsTransactions) { await mongoose.disconnect(); throw new Error('MONGO_TRANSACTIONS=required exige replica set ou mongos.'); }
}
export function database() {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) throw new ApiError(503,'DATABASE_UNAVAILABLE','MongoDB indisponível.');
  return mongoose.connection.db;
}
let tail: Promise<unknown> = Promise.resolve();
export async function mutate<T>(action: (session?: ClientSession) => Promise<T>): Promise<T> {
  // Uma instância escritora serializa verificação/alteração, inclusive em replica
  // set: uma leitura de FK isolada não impede write skew entre transações.
  const previous = tail;
  let release!: () => void;
  tail = new Promise<void>(resolve => { release = resolve; });
  await previous;
  try {
    if (supportsTransactions) {
      const session = await mongoose.startSession();
      try { return await session.withTransaction(() => action(session)); } finally { await session.endSession(); }
    }
    // Standalone não oferece rollback multi-documento; veja mongodb-modeling.md.
    return await action();
  } finally { release(); }
}

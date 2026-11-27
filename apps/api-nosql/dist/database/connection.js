import mongoose from 'mongoose';
import { ApiError } from '../errors/ApiError.js';
mongoose.set('bufferCommands', false);
export let supportsTransactions = false;
export async function connectDatabase() {
    if (!process.env.MONGO_URI)
        throw new Error('Configure MONGO_URI no arquivo .env.');
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 5000, autoIndex: false });
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    supportsTransactions = process.env.MONGO_TRANSACTIONS !== 'off' && (Boolean(hello.setName) || hello.msg === 'isdbgrid');
    if (process.env.MONGO_TRANSACTIONS === 'required' && !supportsTransactions) {
        await mongoose.disconnect();
        throw new Error('MONGO_TRANSACTIONS=required exige replica set ou mongos.');
    }
}
export function database() {
    if (mongoose.connection.readyState !== 1 || !mongoose.connection.db)
        throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'MongoDB indisponível.');
    return mongoose.connection.db;
}
let tail = Promise.resolve();
export async function mutate(action) {
    // Uma instância escritora serializa verificação/alteração, inclusive em replica
    // set: uma leitura de FK isolada não impede write skew entre transações.
    const previous = tail;
    let release;
    tail = new Promise(resolve => { release = resolve; });
    await previous;
    try {
        if (supportsTransactions) {
            const session = await mongoose.startSession();
            try {
                return await session.withTransaction(() => action(session));
            }
            finally {
                await session.endSession();
            }
        }
        // Standalone não oferece rollback multi-documento; veja mongodb-modeling.md.
        return await action();
    }
    finally {
        release();
    }
}

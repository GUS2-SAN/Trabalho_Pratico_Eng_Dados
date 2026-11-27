import express from 'express';
import { database, supportsTransactions } from './database/connection.js';
import { routes } from './routes/index.js';
import { errorHandler } from './errors/ApiError.js';
export function createApp() {
    const app = express();
    app.disable('x-powered-by');
    app.use(express.json({ limit: '256kb' }));
    app.use((req, res, next) => {
        if (req.headers.origin === (process.env.WEB_ORIGIN ?? 'http://localhost:3000')) {
            res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
            res.setHeader('Vary', 'Origin');
        }
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        if (req.method === 'OPTIONS') {
            res.status(204).end();
            return;
        }
        next();
    });
    app.get('/health', async (_req, res) => {
        try {
            await database().command({ ping: 1 });
            res.json({ status: 'ok', database: 'mongodb', transactions: supportsTransactions });
        }
        catch {
            res.status(503).json({ status: 'error', database: 'mongodb' });
        }
    });
    app.get('/api/nosql/stats', async (_req, res) => {
        const names = ['usuarios', 'estudantes', 'cursos', 'vinculos'];
        const counts = await Promise.all(names.map(name => database().collection(name).countDocuments()));
        res.json(Object.fromEntries(names.map((name, index) => [name, counts[index]])));
    });
    app.use('/api/nosql', routes);
    app.use((_req, res) => { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Rota não encontrada.' } }); });
    app.use(errorHandler);
    return app;
}

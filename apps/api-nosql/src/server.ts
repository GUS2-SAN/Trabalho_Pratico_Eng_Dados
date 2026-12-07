import 'dotenv/config';
import mongoose from 'mongoose';
import { createApp } from './app.js';
import { connectDatabase, transactionMode } from './database/connection.js';

const mode = transactionMode();
try { await connectDatabase(); }
catch {
  console.error('MongoDB indisponível no início; confira MONGO_URI e o modo de transações.');
  if (mode === 'required') process.exit(1);
}
const server = createApp().listen(Number(process.env.PORT ?? 3002),() => { console.log(`API NoSQL em http://localhost:${process.env.PORT ?? 3002}`); });
for (const signal of ['SIGINT','SIGTERM']) process.on(signal,() => { server.close(() => { void mongoose.disconnect().finally(() => process.exit(0)); }); });

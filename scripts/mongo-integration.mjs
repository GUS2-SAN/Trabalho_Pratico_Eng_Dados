/** Real disposable MongoDB checks. No Docker, credentials or production connection. */
import { MongoMemoryServer, MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { resetNoSql, verifyNoSql } from './nosql-admin.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
process.env.MONGOMS_DOWNLOAD_DIR ??= path.join(root,'.cache','mongodb');
const download = { downloadDir: process.env.MONGOMS_DOWNLOAD_DIR, version: process.env.MONGOMS_VERSION ?? '7.0.24' };
async function runShellScripts(uri) {
  await mongoose.connect(uri,{ dbName: 'ufs_script_validation' });
  const database = mongoose.connection.db;
  const previousReset = process.env.ALLOW_DATABASE_RESET;
  process.env.ALLOW_DATABASE_RESET = 'true';
  let shell;
  try {
    shell = await resetNoSql(database);
    // A verificação não pode remover um documento anterior que use o antigo
    // identificador fixo de um probe. O fixture é retirado somente por este teste.
    const previousId = '__test_missing_nome';
    await database.collection('cursos').insertOne({ _id: previousId, idcurso: -2147483646, nome: 'Registro preexistente à verificação', turno: 'Noturno' });
    try {
      await verifyNoSql(database);
      assert.ok(await database.collection('cursos').findOne({ _id: previousId }),'A verificação apagou um documento preexistente.');
    } finally { await database.collection('cursos').deleteOne({ _id: previousId }); }
    // Replay the seed: all keys must remain unique and the quantities unchanged.
    const before = Object.fromEntries(await Promise.all(shell.context.ufsCollections.map(async name => [name,await database.collection(name).countDocuments()])));
    await shell.load('database/nosql/04-seed.js');
    const after = Object.fromEntries(await Promise.all(shell.context.ufsCollections.map(async name => [name,await database.collection(name).countDocuments()])));
    assert.deepEqual(after,before,'Repeated official seed must be idempotent.');
    assert.equal(after.usuarios,28);
    assert.equal(after.professores,15);
    assert.equal(after.turmas,27);
    console.log(`MongoDB scripts reais e seed idempotente: ${JSON.stringify(after)}`);
  } finally {
    if (previousReset === undefined) delete process.env.ALLOW_DATABASE_RESET;
    else process.env.ALLOW_DATABASE_RESET = previousReset;
    await database.dropDatabase();
    await mongoose.disconnect();
  }
}

async function runAdminCommands(uri) {
  const isolated = new URL(uri);
  isolated.pathname = '/ufs_cli_validation';
  const env = { ...process.env, MONGO_URI: isolated.toString() };
  delete env.ALLOW_DATABASE_RESET;
  for (const action of ['nosql-reset','nosql-verify']) {
    const code = await new Promise((resolve,reject) => {
      const child = spawn(process.execPath,['scripts/database.mjs',action],{ cwd: root, env, stdio: 'inherit' });
      child.once('error',reject);
      child.once('exit',code => resolve(code));
    });
    assert.equal(code,0,`Ação ${action} deve funcionar sem configuração adicional de confirmação.`);
  }
  await mongoose.connect(isolated.toString());
  try { await mongoose.connection.db.dropDatabase(); }
  finally { await mongoose.disconnect(); }
  console.log('Comandos db:nosql:reset e db:nosql:verify aprovados sem flag adicional.');
}

async function runCrud(uri,transactions) {
  const tsx = fileURLToPath(import.meta.resolve('tsx/cli'));
  const result = await new Promise((resolve,reject) => {
    const child = spawn(process.execPath,[tsx,'--test','apps/api-nosql/test/integration.test.ts'],{
      cwd: root, stdio: 'inherit', env: { ...process.env, MONGO_TEST_URI: uri, MONGO_TEST_TRANSACTIONS: transactions ? 'required' : 'auto', MONGO_TEST_EXPECT_TRANSACTIONS: String(transactions) }
    });
    child.once('error',reject);
    child.once('exit',code => resolve(code));
  });
  assert.equal(result,0,`MongoDB CRUD suite failed (transactions=${transactions}).`);
}

async function requireTransactionsRejectsStandalone(uri) {
  const code = "import assert from 'node:assert/strict'; import mongoose from 'mongoose'; import { connectDatabase } from './apps/api-nosql/src/database/connection.ts'; await assert.rejects(connectDatabase(), /required exige replica set/); assert.equal(mongoose.connection.readyState, 0);";
  const result = await new Promise((resolve,reject) => {
    const child = spawn(process.execPath,['--import','tsx','--input-type=module','-e',code],{
      cwd: root, stdio: 'inherit', env: { ...process.env, MONGO_URI: uri, MONGO_TRANSACTIONS: 'required' }
    });
    child.once('error',reject);
    child.once('exit',resolve);
  });
  assert.equal(result,0,'O perfil required deve recusar standalone antes de aceitar mutações.');
  console.log('Perfil final required recusa MongoDB standalone, conforme documentado.');
}

let standalone;
let replica;
try {
  standalone = await MongoMemoryServer.create({ binary: download, instance: { dbName: 'universidade' } });
  console.log('MongoDB standalone iniciado; validando os scripts mongosh e CRUD.');
  await runShellScripts(standalone.getUri());
  await runAdminCommands(standalone.getUri());
  await requireTransactionsRejectsStandalone(standalone.getUri());
  await runCrud(standalone.getUri(),false);
  await standalone.stop(); standalone = undefined;
  replica = await MongoMemoryReplSet.create({ binary: download, replSet: { count: 1, storageEngine: 'wiredTiger' } });
  console.log('MongoDB replica set iniciado; validando CRUD com transações obrigatórias.');
  await runCrud(replica.getUri(),true);
  console.log('MongoDB: scripts, seed, auditoria, standalone e transações aprovados.');
} finally {
  if (mongoose.connection.readyState) await mongoose.disconnect();
  if (standalone) await standalone.stop();
  if (replica) await replica.stop();
}

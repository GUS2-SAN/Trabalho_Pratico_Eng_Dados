import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const require = createRequire(import.meta.url);
export function createMongoShell(database) {
  const db = new Proxy({}, { get(_target,name) {
    if (name === 'getName') return () => database.databaseName;
    if (name === 'getCollectionNames') return async () => (await database.listCollections().toArray()).map(collection => collection.name);
    if (name === 'getCollection') return collection => database.collection(collection);
    if (name === 'createCollection') return database.createCollection.bind(database);
    if (name === 'runCommand') return database.command.bind(database);
    return database.collection(String(name));
  } });
  const check = Object.assign((condition,message) => assert.ok(condition,message),{
    eq: (expected,actual,message) => assert.deepEqual(actual,expected,message),
    commandWorked: result => assert.equal(result.ok,1)
  });
  let context;
  const load = async filename => {
    const absolute = path.resolve(root,filename);
    assert.ok(absolute.startsWith(`${root}${path.sep}`),'Script must be inside the repository.');
    const source = await readFile(absolute,'utf8');
    await new vm.Script(`(async () => {\n${source}\n})()`,{ filename: absolute }).runInContext(context);
  };
  context = vm.createContext({ db, load, require, process: { env: { ALLOW_DATABASE_RESET: process.env.ALLOW_DATABASE_RESET, NOSQL_SCRIPTS_DIR: path.join(root,'database','nosql') } }, assert: check, print: message => console.log(message) });
  return { load, context };
}

export async function resetNoSql(database) {
  const shell = createMongoShell(database);
  await shell.load('database/nosql/reset.js');
  return shell;
}
export async function verifyNoSql(database) {
  const shell = createMongoShell(database);
  await shell.load('database/nosql/05-validation-tests.js');
  await shell.load('database/nosql/06-audit-references.js');
}

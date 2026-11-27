import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const require = createRequire(import.meta.url);
const mongoMethods = new Set(['getCollectionNames','createCollection','runCommand','createIndex','insertOne','insertMany','updateOne','updateMany','replaceOne','deleteOne','deleteMany','drop','findOne','toArray','countDocuments']);
const asyncFunctions = new Set(['load','expectRejected','check','unique']);

// mongosh awaits its database operations. This AST adapter adds the equivalent
// awaits for the official Node driver, running the very same versioned scripts.
function shellToNode(source,filename) {
  const ast = ts.createSourceFile(filename,source,ts.ScriptTarget.ESNext,true,ts.ScriptKind.JS);
  const transformed = ts.transform(ast,[context => {
    const factory = context.factory;
    const hasAwait = node => {
      if (ts.isAwaitExpression(node)) return true;
      if (ts.isFunctionLike(node)) return false;
      return Boolean(ts.forEachChild(node,hasAwait));
    };
    const visit = node => {
      let result = ts.visitEachChild(node,visit,context);
      if (ts.isCallExpression(result)) {
        const expression = result.expression;
        const asynchronous = ts.isPropertyAccessExpression(expression) ? mongoMethods.has(expression.name.text) : ts.isIdentifier(expression) && asyncFunctions.has(expression.text);
        if (asynchronous) return factory.createAwaitExpression(result);
      }
      if ((ts.isFunctionDeclaration(result) || ts.isFunctionExpression(result) || ts.isArrowFunction(result)) && result.body && hasAwait(result.body)) {
        const modifiers = [factory.createModifier(ts.SyntaxKind.AsyncKeyword),...(result.modifiers ?? []).filter(modifier => modifier.kind !== ts.SyntaxKind.AsyncKeyword)];
        if (ts.isFunctionDeclaration(result)) result = factory.updateFunctionDeclaration(result,modifiers,result.asteriskToken,result.name,result.typeParameters,result.parameters,result.type,result.body);
        else if (ts.isFunctionExpression(result)) result = factory.updateFunctionExpression(result,modifiers,result.asteriskToken,result.name,result.typeParameters,result.parameters,result.type,result.body);
        else result = factory.updateArrowFunction(result,modifiers,result.typeParameters,result.parameters,result.type,result.equalsGreaterThanToken,result.body);
      }
      return result;
    };
    return node => ts.visitNode(node,visit);
  }]);
  const output = ts.createPrinter().printFile(transformed.transformed[0]);
  transformed.dispose();
  return `(async () => {\n${output}\n})()`;
}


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
    await new vm.Script(shellToNode(source,absolute),{ filename: absolute }).runInContext(context);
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

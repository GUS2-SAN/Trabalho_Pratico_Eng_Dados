import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const source = readFileSync(new URL('../../../database/nosql/05-validation-tests.js',import.meta.url),'utf8');
const require = createRequire(import.meta.url);
const shellAssert = Object.assign((value: unknown,message?: string) => assert.ok(value,message),{
  eq: (expected: unknown,actual: unknown,message?: string) => assert.equal(actual,expected,message)
});

test('prova negativa não remove documento preexistente quando a inserção falha',async () => {
  let removals = 0;
  const context = vm.createContext({ require, assert: shellAssert, print: () => {}, db: {
    getCollection: () => ({
      insertOne: async () => { throw Object.assign(new Error('Colisão com documento preexistente'),{ code: 11000 }); },
      deleteOne: async () => { removals++; }
    })
  } });
  await assert.rejects(new vm.Script(`(async () => { ${source} })()`).runInContext(context));
  assert.equal(removals,0);
});

test('prova negativa limpa somente a inserção inesperadamente aceita antes de falhar',async () => {
  let inserted: unknown;
  let removed: unknown;
  const context = vm.createContext({ require, assert: shellAssert, print: () => {}, db: {
    getCollection: () => ({
      insertOne: async (document: { _id: unknown }) => { inserted = document._id; },
      deleteOne: async (filter: { _id: unknown }) => { removed = filter._id; }
    })
  } });
  await assert.rejects(new vm.Script(`(async () => { ${source} })()`).runInContext(context));
  assert.match(String(inserted),/^__validation_/);
  assert.equal(removed,inserted);
});

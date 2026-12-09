import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import {
  loadReadinessRequirements, postgresTlsPolicy, assessPostgresMetadata,
  assessMongoMetadata, selectMongoDatabase, checkHopMongoConfiguration, verifyAws,
} from '../scripts/aws-verify.mjs';

test('readiness deriva objetos DW e índices/validators das declarações locais sem acessar bancos', async () => {
  const required = await loadReadinessRequirements();
  assert.equal(required.warehouse.tables.length, 7);
  assert.equal(required.warehouse.identities.length, 5);
  assert.equal(required.warehouse.views.length, 9);
  assert.ok(required.warehouse.functions.includes('dw.numero(text)'));
  assert.ok(required.warehouse.functions.includes('dw.identidade(text,text,jsonb)'));
  assert.equal(required.mongo.collections.length, 15);
  assert.ok(required.mongo.collections.includes('counters'));
  assert.equal(required.mongo.indexes.length, 23);
  const composite = required.mongo.indexes.find(index => index.collection === 'turmas' && Object.keys(index.key).length === 4);
  assert.equal(composite.options.unique, true);
  assert.deepEqual(composite.options.partialFilterExpression, { numero: { $type: 'number' }, semestre: { $type: 'number' }, ano: { $type: 'number' } });
});

test('TLS PostgreSQL e política JDBC são separadas e exigem verify-full e CA absoluta', () => {
  for (const prefix of ['PG_SOURCE','DW']) {
    const environment = { [`${prefix}_SSL`]: 'true', [`${prefix}_SSL_CA`]: resolve('public-ca.pem') };
    const valid = postgresTlsPolicy(environment, prefix);
    assert.equal(valid.source_tls.ready, true);assert.equal(valid.jdbc_config.ready, true);
    const disabled = postgresTlsPolicy({ ...environment, [`${prefix}_SSLMODE`]: 'disable' }, prefix);
    assert.equal(disabled.source_tls.ready, true);assert.equal(disabled.jdbc_config.ready, false);
    assert.equal(disabled.jdbc_config.status, 'VERIFY_FULL_REQUIRED');
    assert.equal(postgresTlsPolicy({ ...environment, [`${prefix}_SSL_CA`]: '' }, prefix).source_tls.ready, false);
    assert.equal(postgresTlsPolicy({ ...environment, [`${prefix}_SSL`]: 'false' }, prefix).source_tls.ready, false);
    assert.equal(postgresTlsPolicy({ ...environment, [`${prefix}_SSL_CA`]: 'relative-ca.pem' }, prefix).jdbc_config.status, 'ABSOLUTE_CA_PATH_REQUIRED');
  }
});

const warehouse = { tables: ['staging_raw','dim_professor'], views: ['v_professor'], functions: ['dw.numero(text)'], identities: [{ table: 'dim_professor', column: 'sk_professor' }] };
function postgresFacts() {
  return { identity: { version_number: 160015 }, schema: { exists: true, can_usage: true, can_create: false },
    privileges: warehouse.tables.map(table => ({ table, can_select: true, can_insert: true, can_update: true, can_delete: true, can_truncate: false })),
    views: [{ name: 'v_professor', can_select: true }], functions: [{ signature: 'dw.numero(text)', can_execute: true }],
    sequences: [{ table: 'dim_professor', column: 'sk_professor', can_nextval: true }],
    capabilities: { superuser: false, create_database: false, create_role: false } };
}

test('tabelas com DML não bastam sem USAGE de schema, views, funções e sequências DW', () => {
  assert.equal(assessPostgresMetadata('DW', postgresFacts(), warehouse).ready, true);
  for (const change of [
    facts => { facts.schema.can_usage = false; },
    facts => { facts.schema.exists = false; },
    facts => { facts.views = []; },
    facts => { facts.views[0].can_select = false; },
    facts => { facts.functions[0].can_execute = false; },
    facts => { facts.sequences[0].can_nextval = false; },
    facts => { facts.privileges[0].can_insert = false; },
    facts => { facts.privileges = []; },
  ]) {
    const facts = postgresFacts();change(facts);
    assert.equal(assessPostgresMetadata('DW', facts, warehouse).ready, false);
  }
});

test('DW rejeita CREATE/TRUNCATE/admin e fonte aceita leitor sem DML', () => {
  for (const change of [
    facts => { facts.schema.can_create = true; }, facts => { facts.privileges[0].can_truncate = true; },
    facts => { facts.capabilities.create_role = true; }, facts => { facts.capabilities.create_database = true; }, facts => { facts.capabilities.superuser = true; },
  ]) {
    const facts = postgresFacts();change(facts);
    assert.equal(assessPostgresMetadata('DW', facts, warehouse).status, 'ETL_ROLE_TOO_PRIVILEGED');
  }
  const source = postgresFacts();
  source.privileges = [{ table: 'usuario', can_select: true, can_insert: false, can_update: false, can_delete: false }];
  const result = assessPostgresMetadata('PG_SOURCE', source, { tables: ['usuario'], views: [], functions: [], identities: [] });
  assert.equal(result.ready, true);
});

const mongo = { collections: ['usuarios'], validators: { usuarios: { $jsonSchema: { bsonType: 'object', required: ['cpf'], properties: { cpf: { bsonType: 'string' } } } } },
  indexes: [
    { collection: 'usuarios', key: { cpf: 1 }, options: { unique: true } },
    { collection: 'usuarios', key: { login: 1 }, options: { unique: true, partialFilterExpression: { login: { $type: 'string' } } } },
    { collection: 'usuarios', key: { nome: 1, cpf: 1 }, options: {} },
  ] };
function mongoFacts() {
  return { collections: [{ name: 'usuarios', options: { validator: structuredClone(mongo.validators.usuarios), validationLevel: 'strict', validationAction: 'error' } }],
    indexes: { usuarios: mongo.indexes.map(expected => ({ key: structuredClone(expected.key), ...structuredClone(expected.options) })) } };
}

test('Mongo exige validators completos strict/error; validator vazio ou permissivo não fica pronto', () => {
  const valid = mongoFacts();assert.equal(assessMongoMetadata(valid.collections, valid.indexes, mongo, true).ready, true);
  for (const change of [
    facts => { facts.collections[0].options.validator = {}; }, facts => { facts.collections[0].options.validator = { $jsonSchema: {} }; },
    facts => { facts.collections[0].options.validationAction = 'warn'; }, facts => { facts.collections[0].options.validationLevel = 'moderate'; },
    facts => { facts.collections = []; },
  ]) {
    const facts = mongoFacts();change(facts);assert.equal(assessMongoMetadata(facts.collections, facts.indexes, mongo, true).ready, false);
  }
  assert.equal(assessMongoMetadata(valid.collections, valid.indexes, mongo, false).status, 'REPLICA_SET_REQUIRED');
});

test('Mongo exige índices UNIQUE, chaves compostas ordenadas e filtros parciais oficiais', () => {
  for (const change of [
    facts => { facts.indexes.usuarios = []; }, facts => { facts.indexes.usuarios[0].unique = false; },
    facts => { delete facts.indexes.usuarios[1].partialFilterExpression; }, facts => { facts.indexes.usuarios[0].sparse = true; },
    facts => { facts.indexes.usuarios[2].key = { cpf: 1, nome: 1 }; },
  ]) {
    const facts = mongoFacts();change(facts);
    assert.equal(assessMongoMetadata(facts.collections, facts.indexes, mongo, true).status, 'INDEXES_INCOMPLETE');
  }
});

test('database Mongo segue URI nativa sem override silencioso nem database de administração', () => {
  assert.equal(selectMongoDatabase('atividade2', 'atividade2').ready, true);
  assert.equal(selectMongoDatabase('atividade2', undefined).ready, true);
  assert.equal(selectMongoDatabase('atividade2', 'other').status, 'MONGODB_DATABASE_MISMATCH');
  for (const database of ['admin','local','config']) assert.equal(selectMongoDatabase(database, database).ready, false);
});

test('política Hop Mongo valida override/TLS/CA sem iniciar Hop, keytool ou conexão', async () => {
  const environment = { MONGO_URI: 'mongodb://localhost:27017/atividade2?replicaSet=ufs&directConnection=true', HOP_MONGO_URI: 'mongodb://localhost:27017/atividade2?tls=true&authSource=admin' };
  const options = { dbName: 'atividade2' };
  const valid = await checkHopMongoConfiguration(environment, options);
  assert.equal(valid.ready, true);assert.equal(valid.connection_tested, false);
  assert.equal((await checkHopMongoConfiguration({ ...environment, HOP_MONGO_URI: 'mongodb://localhost/other?tls=true' }, options)).status, 'HOP_DATABASE_MISMATCH');
  assert.equal((await checkHopMongoConfiguration({ ...environment, HOP_MONGO_URI: 'mongodb://localhost/atividade2' }, options)).status, 'HOP_TLS_REQUIRED');
  assert.equal((await checkHopMongoConfiguration({ MONGO_URI: environment.MONGO_URI }, options)).status, 'HOP_CONFIGURATION_INVALID');
  assert.equal((await checkHopMongoConfiguration(environment, { ...options, tlsCAFile: resolve('missing-ca.pem') })).status, 'HOP_CA_REQUIRED');
  assert.equal((await checkHopMongoConfiguration({ ...environment, MONGO_TLS_CA: resolve('missing-ca.pem') }, options)).status, 'HOP_CONFIGURATION_INVALID');
});

test('importação não executa CLI; configuração explicitamente vazia retorna sem conexões ou probes', async () => {
  const report = await verifyAws({});
  assert.equal(report.read_only, true);assert.equal(report.ready, false);
  assert.ok(Object.values(report.checks).every(check => check.status === 'CONFIGURATION_INCOMPLETE'));
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { connectDatabase, supportsTransactions } from '../src/database/connection.js';

test('Mongo real: CRUD das quatro entidades, índices, validators e integridade da API',{
  skip: !process.env.MONGO_TEST_URI,
  timeout: 60000
},async () => {
  const dbName = `ufs_integration_${process.pid}_${Date.now()}`;
  const isolated = new URL(process.env.MONGO_TEST_URI!);
  isolated.pathname = `/${dbName}`;
  process.env.MONGO_URI = isolated.toString();
  process.env.MONGO_TRANSACTIONS = process.env.MONGO_TEST_TRANSACTIONS ?? 'auto';
  await connectDatabase();
  if (process.env.MONGO_TEST_EXPECT_TRANSACTIONS) assert.equal(supportsTransactions,process.env.MONGO_TEST_EXPECT_TRANSACTIONS === 'true');
  const db = mongoose.connection.db!;
  const schemaPath = fileURLToPath(new URL('../../../database/nosql/schema.js',import.meta.url));
  const context = vm.createContext({});
  vm.runInContext(readFileSync(schemaPath,'utf8'),context);
  for (const [name,validator] of Object.entries(context.ufsValidators)) await db.createCollection(name,{ validator: validator as never });
  await db.collection('usuarios').createIndex({ cpf: 1 },{ unique: true });
  await db.collection('usuarios').createIndex({ login: 1 },{ unique: true, partialFilterExpression: { login: { $type: 'string' } } });
  await db.collection('estudantes').createIndex({ mat_estudante: 1 },{ unique: true });
  await db.collection('estudantes').createIndex({ cpf: 1 },{ unique: true, partialFilterExpression: { cpf: { $type: 'string' } } });
  await db.collection('cursos').createIndex({ idcurso: 1 },{ unique: true });
  await db.collection('cursos').createIndex({ nome: 1, turno: 1, campus: 1, nivel: 1 },{ unique: true, partialFilterExpression: { campus: { $type: 'string' }, nivel: { $type: 'string' } } });
  await db.collection('vinculos').createIndex({ idvinculo: 1 },{ unique: true });
  const server = createApp().listen(0,'127.0.0.1');
  await new Promise<void>(resolve => server.once('listening',resolve));
  const address = server.address() as { port: number };
  const url = `http://127.0.0.1:${address.port}`;
  const request = async (method: string,path: string,body?: unknown) => {
    const response = await fetch(`${url}/api/nosql${path}`,{ method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, data: response.status === 204 ? null : await response.json() };
  };
  try {
    assert.equal((await fetch(`${url}/health`)).status,200);
    assert.equal((await request('POST','/usuarios',{ cpf: '1', nome: 'Pessoa', login: 'pessoa' })).status,201);
    assert.equal((await request('POST','/usuarios',{ cpf: '1', nome: 'Duplicado' })).status,409);
    assert.equal((await request('POST','/usuarios',{ cpf: '2', nome: 'Outra', login: 'pessoa' })).status,409);
    assert.equal((await request('POST','/usuarios',{ cpf: '3' })).status,422);
    assert.equal((await request('GET','/usuarios/1')).data.nome,'Pessoa');
    assert.equal((await request('PUT','/usuarios/1',{ cpf: '2', nome: 'Renomeada' })).status,200);
    assert.equal((await request('GET','/usuarios/1')).status,404);
    assert.equal((await request('POST','/estudantes',{ mat_estudante: 'E1', cpf: '999' })).status,422);
    assert.equal((await request('POST','/estudantes',{ mat_estudante: 'E1', cpf: '2', mc: 20 })).status,201);
    assert.equal((await request('POST','/estudantes',{ mat_estudante: 'E1' })).status,409);
    if (supportsTransactions) {
      // Force a failure after the parent and one dependent were already changed.
      // A transaction must roll both writes back, not merely reject the request.
      await db.collection('professores').insertOne({ mat_professor: 'P1', cpf: '2' });
      await db.command({ collMod: 'professores', validator: { $jsonSchema: { properties: { cpf: { enum: ['2',null] } } } } });
      assert.equal((await request('PUT','/usuarios/2',{ cpf: '3', nome: 'Tentativa revertida' })).status,422);
      assert.equal((await request('GET','/usuarios/2')).data.nome,'Renomeada');
      assert.equal((await request('GET','/usuarios/3')).status,404);
      assert.equal((await request('GET','/estudantes/E1')).data.cpf,'2');
      await db.command({ collMod: 'professores', validator: context.ufsValidators.professores });
    }
    const course = await request('POST','/cursos',{ nome: 'Computação', turno: 'Noturno', campus: 'São Cristóvão', nivel: 'Graduação' });
    assert.equal(course.status,201);
    const courseId = course.data.idcurso;
    assert.equal((await request('GET',`/cursos/${courseId}`)).status,200);
    assert.equal((await request('POST','/cursos',{ nome: 'Computação', turno: 'Noturno', campus: 'São Cristóvão', nivel: 'Graduação' })).status,409);
    assert.equal((await request('POST','/cursos',{ nome: 'X', turno: 'Integral' })).status,422);
    assert.equal((await request('PUT',`/cursos/${courseId}`,{ nome: 'Computação atualizada', turno: 'Noturno' })).status,200);
    assert.equal((await request('POST','/vinculos',{ mat_estudante: 'ausente', curso: courseId })).status,422);
    const link = await request('POST','/vinculos',{ mat_estudante: 'E1', curso: courseId, status: 'Ativo' });
    assert.equal(link.status,201);
    assert.equal((await request('GET',`/vinculos/${link.data.idvinculo}`)).status,200);
    assert.equal((await request('PUT',`/vinculos/${link.data.idvinculo}`,{ mat_estudante: 'E1', curso: courseId, status: 'Formando' })).status,200);
    assert.equal((await request('PUT','/estudantes/E1',{ mat_estudante: 'E2', cpf: '2', mc: -1 })).status,200);
    assert.equal((await request('GET',`/vinculos/${link.data.idvinculo}`)).data.mat_estudante,'E2');
    await db.collection('turmas').insertOne({ id_turma: 1, cod_disc: 'COMP0196', professores: [], matriculas: [{ mat_estudante: 'E2', nota: null }] });
    await db.collection('planos').insertOne({ mat_estudante: 'E2', ano: 2025 });
    assert.equal((await request('DELETE','/estudantes/E2')).status,409);
    await db.collection('planos').deleteMany({});
    assert.equal((await request('DELETE','/cursos/'+courseId)).status,204);
    assert.equal((await request('GET',`/vinculos/${link.data.idvinculo}`)).data.curso,null);
    assert.equal((await request('DELETE','/usuarios/2')).status,204);
    assert.equal((await request('GET','/estudantes/E2')).data.cpf,null);
    assert.equal((await request('DELETE','/estudantes/E2')).status,204);
    assert.equal((await request('GET',`/vinculos/${link.data.idvinculo}`)).data.mat_estudante,null);
    assert.deepEqual((await db.collection('turmas').findOne({ id_turma: 1 }))!.matriculas,[]);
    assert.equal((await request('DELETE',`/vinculos/${link.data.idvinculo}`)).status,204);
    for (const entity of ['usuarios','estudantes','cursos','vinculos']) assert.equal((await request('GET',`/${entity}`)).status,200);
    await assert.rejects(db.collection('cursos').insertOne({ idcurso: 99, turno: 'Noturno' }),{ code: 121 });
    await assert.rejects(db.collection('turmas').insertOne({ id_turma: 2, cod_disc: 'X', professores: [], matriculas: [{ mat_estudante: 'A' },{ mat_estudante: 'A' }] }),{ code: 121 });
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await db.dropDatabase();
    await mongoose.disconnect();
  }
});

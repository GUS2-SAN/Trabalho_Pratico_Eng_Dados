import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { connectDatabase, supportsTransactions } from '../src/database/connection.js';
import { createMongoShell } from '../../../scripts/nosql-admin.mjs';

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
  const db = mongoose.connection.db!;
  let server: Server | undefined;
  try {
    if (process.env.MONGO_TEST_EXPECT_TRANSACTIONS) assert.equal(supportsTransactions,process.env.MONGO_TEST_EXPECT_TRANSACTIONS === 'true');
    // Usa as mesmas definições versionadas de produção, incluindo todos os índices.
    const shell = createMongoShell(db);
    for (const file of ['01-collections.js','02-validators.js','03-indexes.js']) await shell.load(`database/nosql/${file}`);
    const context = shell.context;
    const listener = createApp().listen(0,'127.0.0.1');
    server = listener;
    await new Promise<void>(resolve => listener.once('listening',resolve));
    const address = listener.address() as { port: number };
    const url = `http://127.0.0.1:${address.port}`;
    const request = async (method: string,path: string,body?: unknown) => {
      const response = await fetch(`${url}/api/nosql${path}`,{ method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
      return { status: response.status, data: response.status === 204 ? null : await response.json() };
    };
    assert.equal((await fetch(`${url}/health`)).status,200);
    assert.equal((await request('POST','/usuarios',{ cpf: '12', nome: 'Data inválida', data_nascimento: '0000-01-01' })).status,422);
    // IDs explícitos negativos são permitidos por INT e não podem criar um
    // contador negativo nem produzir uma resposta de falha após persistir.
    assert.equal((await request('POST','/cursos',{ idcurso: -1, nome: 'Identificador negativo', turno: 'Noturno' })).status,201);
    assert.equal((await db.collection('counters').findOne({ _id: 'cursos' } as never))!.value,0);
    assert.equal((await request('DELETE','/cursos/-1')).status,204);
    assert.equal((await request('POST','/vinculos',{ idvinculo: -1 })).status,201);
    assert.equal((await db.collection('counters').findOne({ _id: 'vinculos' } as never))!.value,0);
    assert.equal((await request('DELETE','/vinculos/-1')).status,204);
    assert.equal((await request('POST','/cursos',{ idcurso: true, nome: 'Inválido', turno: 'Noturno' })).status,422);
    assert.equal((await request('POST','/usuarios',{ cpf: '1', nome: 'Pessoa', login: 'pessoa' })).status,201);
    assert.equal((await request('POST','/usuarios',{ cpf: '1', nome: 'Duplicado' })).status,409);
    assert.equal((await request('POST','/usuarios',{ cpf: '2', nome: 'Outra', login: 'pessoa' })).status,409);
    assert.equal((await request('POST','/usuarios',{ cpf: '3' })).status,422);
    assert.equal((await request('GET','/usuarios/1')).data.nome,'Pessoa');
    assert.equal((await request('POST','/estudantes',{ mat_estudante: 'EC1', cpf: '1' })).status,201);
    await db.collection('professores').insertOne({ mat_professor: 'PC1', cpf: '1' });
    assert.equal((await request('PUT','/usuarios/1',{ cpf: '2', nome: 'Renomeada' })).status,200);
    assert.equal((await request('GET','/usuarios/1')).status,404);
    assert.equal((await request('GET','/estudantes/EC1')).data.cpf,'2');
    assert.equal((await db.collection('professores').findOne({ mat_professor: 'PC1' }))!.cpf,'2');
    assert.equal((await request('DELETE','/estudantes/EC1')).status,204);
    await db.collection('professores').deleteOne({ mat_professor: 'PC1' });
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
    assert.equal((await request('POST','/vinculos',{ mat_estudante: 'E1', curso: 2147483647 })).status,422);
    const link = await request('POST','/vinculos',{ mat_estudante: 'E1', curso: courseId, status: 'Ativo' });
    assert.equal(link.status,201);
    assert.equal((await request('GET',`/vinculos/${link.data.idvinculo}`)).status,200);
    assert.equal((await request('PUT',`/vinculos/${link.data.idvinculo}`,{ mat_estudante: 'E1', curso: courseId, status: 'Formando' })).status,200);
    const updatedCourseId = courseId + 100;
    assert.equal((await request('PUT',`/cursos/${courseId}`,{ idcurso: updatedCourseId, nome: 'Computação atualizada', turno: 'Noturno' })).status,200);
    assert.equal((await request('GET',`/cursos/${courseId}`)).status,404);
    assert.equal((await request('GET',`/vinculos/${link.data.idvinculo}`)).data.curso,updatedCourseId);
    await db.collection('disciplinas').insertOne({ cod_disc: 'COMP0196', nome: 'Disciplina do teste de integridade' });
    await db.collection('turmas').insertOne({ id_turma: 1, cod_disc: 'COMP0196', professores: [], matriculas: [{ mat_estudante: 'E1', nota: null }] });
    await db.collection('planos').insertOne({ mat_estudante: 'E1', ano: 2025 });
    assert.equal((await request('PUT','/estudantes/E1',{ mat_estudante: 'E2', cpf: '2', mc: -1 })).status,200);
    assert.equal((await request('GET',`/vinculos/${link.data.idvinculo}`)).data.mat_estudante,'E2');
    assert.equal((await db.collection('turmas').findOne({ id_turma: 1 }))!.matriculas[0].mat_estudante,'E2');
    assert.ok(await db.collection('planos').findOne({ mat_estudante: 'E2', ano: 2025 }));
    assert.equal((await request('DELETE','/estudantes/E2')).status,409);
    assert.equal((await request('GET','/estudantes/E2')).status,200);
    await db.collection('planos').deleteMany({});
    assert.equal((await request('DELETE','/cursos/'+updatedCourseId)).status,204);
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
    assert.equal((await request('POST','/usuarios',{ cpf: '50', nome: 'a\0b' })).status,422);
    const unicode = '😀'.repeat(7);
    assert.equal((await request('POST','/estudantes',{ mat_estudante: unicode })).status,201);
    assert.equal((await request('DELETE',`/estudantes/${encodeURIComponent(unicode)}`)).status,204);
    // VARCHAR PK permite '', '.' e '..'. Query evita normalização do caminho e
    // preserva a diferença entre chave vazia e ausência de chave.
    for (const matricula of ['', '.', '..']) {
      const path = `/estudantes?mat_estudante=${encodeURIComponent(matricula)}`;
      assert.equal((await request('POST','/estudantes',{ mat_estudante: matricula })).status,201);
      assert.equal((await request('GET',path)).data.mat_estudante,matricula);
      assert.equal((await request('PUT',path,{ mat_estudante: matricula, mc: 3 })).data.mc,3);
      const vinculo = await request('POST','/vinculos',{ mat_estudante: matricula });
      assert.equal(vinculo.status,201);
      assert.equal(vinculo.data.mat_estudante,matricula);
      assert.equal((await request('DELETE',path)).status,204);
      assert.equal((await request('GET',`/vinculos/${vinculo.data.idvinculo}`)).data.mat_estudante,null);
      assert.equal((await request('DELETE',`/vinculos/${vinculo.data.idvinculo}`)).status,204);
    }
    assert.ok(Array.isArray((await request('GET','/estudantes')).data));
    assert.equal((await request('PUT','/estudantes',{})).status,422);
    // UNIQUE SQL permite repetições quando componentes opcionais são null.
    const nullableCourse = { nome: 'Sem campus e nível', turno: 'Noturno', campus: null, nivel: null };
    assert.equal((await request('POST','/cursos',nullableCourse)).status,201);
    assert.equal((await request('POST','/cursos',nullableCourse)).status,201);
    // Duas requisições concorrentes na mesma API: qualquer ordem válida deve
    // terminar sem CPF órfão. Isto não promete coordenação entre processos.
    for (const [cpf,matricula] of [['900','CONC1'],['901','CONC2']]) {
      assert.equal((await request('POST','/usuarios',{ cpf, nome: 'Concorrência' })).status,201);
      const operations = [() => request('POST','/estudantes',{ mat_estudante: matricula, cpf }),() => request('DELETE',`/usuarios/${cpf}`)];
      if (cpf === '901') operations.reverse();
      const results = await Promise.all(operations.map(operation => operation()));
      const create = results[cpf === '900' ? 0 : 1];
      const remove = results[cpf === '900' ? 1 : 0];
      assert.equal(remove.status,204);
      assert.ok([201,422].includes(create.status));
      assert.equal(await db.collection('estudantes').countDocuments({ cpf }),0);
      if (create.status === 201) assert.equal((await request('GET',`/estudantes/${matricula}`)).data.cpf,null);
    }
    for (const path of ['/usuarios/999','/estudantes/ZZZZZZZ','/cursos/2147483647','/vinculos/2147483647']) {
      assert.equal((await request('GET',path)).status,404);
      assert.equal((await request('PUT',path,{})).status,404);
      assert.equal((await request('DELETE',path)).status,404);
    }
    await shell.load('database/nosql/06-audit-references.js');
  } finally {
    if (server) { server.closeAllConnections(); await new Promise<void>(resolve => server!.close(() => resolve())); }
    await db.dropDatabase();
    await mongoose.disconnect();
  }
});

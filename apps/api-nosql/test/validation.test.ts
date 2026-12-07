import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpf, keyValue, validate } from '../src/validators/entity.js';
import { ApiError } from '../src/errors/ApiError.js';
import { present } from '../src/models/entities.js';
import { transactionMode } from '../src/database/connection.js';

test('CPF acompanha NUMERIC(13), normaliza zeros e aceita o sinal oficial',() => {
  assert.equal(cpf('0000123'),'123');
  assert.equal(cpf('-1234567890123'),'-1234567890123');
  assert.equal(cpf('1234567890123'),'1234567890123');
  assert.equal(cpf('00000000000001'),'1');
  assert.equal(cpf('+1'),'1');
  assert.equal(cpf('1.5'),'2');
  assert.equal(cpf('-1.5'),'-2');
  assert.equal(cpf('5e-1'),'1');
  assert.throws(() => cpf(Infinity),ApiError);
  assert.throws(() => cpf('12345678901234'),ApiError);
  assert.throws(() => cpf('123x'),ApiError);
});
test('matrícula oficial tem no máximo sete caracteres',() => {
  assert.equal(keyValue('estudantes','E123456'),'E123456');
  assert.throws(() => keyValue('estudantes','E1234567'),ApiError);
  assert.equal(keyValue('estudantes','😀'.repeat(7)),'😀'.repeat(7));
  assert.throws(() => keyValue('estudantes','😀'.repeat(8)),ApiError);
});
test('IDs inteiros não aceitam coerção de arrays, objetos, strings ou booleanos no corpo JSON',async () => {
  for (const value of [[],[12],{},true,false,'12']) {
    await assert.rejects(validate('cursos',{ idcurso: value, nome: 'Curso', turno: 'Noturno' }));
    await assert.rejects(validate('vinculos',{ idvinculo: value }));
  }
  for (const value of [[],[12],{},true,false]) assert.throws(() => keyValue('cursos',value),ApiError);
  assert.equal(keyValue('cursos','12'),12);
});
test('usuário exige nome e preserva arrays e nullable',async () => {
  await assert.rejects(validate('usuarios',{ cpf: '1' }));
  await assert.rejects(validate('usuarios',{ cpf: '1', nome: 'A', email: 'a@ufs.br' }));
  const user = await validate('usuarios',{ cpf: '1', nome: 'A', email: ['a@ufs.br'], telefone: null });
  assert.deepEqual(user.email,['a@ufs.br']);
  assert.equal(user.telefone,null);
  assert.equal((await validate('usuarios',{ cpf: '2', nome: '' })).nome,'');
  assert.deepEqual((await validate('usuarios',{ cpf: '3', nome: 'A', email: ['',null,'a,b'], telefone: [] })).email,['',null,'a,b']);
});
test('limites de texto contam caracteres Unicode; texto não aceita o caractere nulo do PostgreSQL',async () => {
  const name = '😀'.repeat(100);
  assert.equal((await validate('usuarios',{ cpf: '1', nome: name })).nome,name);
  assert.equal((await validate('estudantes',{ mat_estudante: '😀'.repeat(7) })).mat_estudante,'😀'.repeat(7));
  await assert.rejects(validate('usuarios',{ cpf: '1', nome: `${name}😀` }));
  await assert.rejects(validate('usuarios',{ cpf: '1', nome: 'a\0b' }));
  await assert.rejects(validate('usuarios',{ cpf: '1', nome: 'A', email: ['a\0b'] }));
});
test('domínios de curso e vínculo são os enums oficiais',async () => {
  await assert.rejects(validate('cursos',{ idcurso: 1, nome: 'Curso', turno: 'Integral' }));
  await assert.rejects(validate('cursos',{ idcurso: 1, turno: 'Matutino' }));
  await assert.rejects(validate('vinculos',{ idvinculo: 1, status: 'Inativo' }));
  const course = await validate('cursos',{ idcurso: 1, nome: 'Curso', turno: 'Matutino' });
  assert.equal(course.nivel,null);
  const link = await validate('vinculos',{ idvinculo: 1, status: null });
  assert.equal(link.mat_estudante,null);
});
test('MC respeita DECIMAL(2) e não inventa faixa de zero a dez',async () => {
  const positive = await validate('estudantes',{ mat_estudante: 'E1', mc: 20.7 });
  const negative = await validate('estudantes',{ mat_estudante: 'E2', mc: -10.5 });
  assert.equal(positive.mc,21);
  assert.equal(negative.mc,-11);
  await assert.rejects(validate('estudantes',{ mat_estudante: 'E3', mc: 99.5 }));
});
test('datas impossíveis, coerção de tipo e campos inesperados são rejeitados',async () => {
  await assert.rejects(validate('usuarios',{ cpf: '1', nome: 'A', data_nascimento: '2025-02-29' }));
  await assert.rejects(validate('estudantes',{ mat_estudante: 'E1', ano_ingresso: '2025' }));
  await assert.rejects(validate('usuarios',{ cpf: '1', nome: 'A', admin: true }));
  await assert.rejects(validate('usuarios',[]));
  await assert.rejects(validate('usuarios',{ cpf: '1', nome: 'A', data_nascimento: '0000-01-01' }));
  for (const field of ['data_entrada','data_saida']) await assert.rejects(validate('vinculos',{ idvinculo: 1, [field]: '0000-01-01' }));
  const valid = await validate('usuarios',{ cpf: '1', nome: 'A', data_nascimento: '0001-01-01' });
  assert.ok(valid.data_nascimento instanceof Date);
  assert.equal(valid.data_nascimento.toISOString(),'0001-01-01T00:00:00.000Z');
});
test('PUT preserva senha ausente; leitura nunca expõe senha ou campos internos',async () => {
  const user = await validate('usuarios',{ cpf: '1', nome: 'Novo' },{ cpf: '1', nome: 'Anterior', senha: 'valor' });
  assert.equal(user.senha,'valor');
  assert.deepEqual(present({ _id: 'id', __v: 1, nome: 'A', senha: 'valor' }),{ nome: 'A' });
});
test('configuração de transações aceita somente os três modos documentados',() => {
  for (const mode of ['auto','required','off'] as const) assert.equal(transactionMode(mode),mode);
  for (const mode of ['requred','',true,null]) assert.throws(() => transactionMode(mode),/MONGO_TRANSACTIONS/);
});

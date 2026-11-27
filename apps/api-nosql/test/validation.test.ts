import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpf, keyValue, validate } from '../src/validators/entity.js';
import { ApiError } from '../src/errors/ApiError.js';
import { present } from '../src/models/entities.js';

test('CPF acompanha NUMERIC(13), normaliza zeros e aceita o sinal oficial',() => {
  assert.equal(cpf('0000123'),'123');
  assert.equal(cpf('-1234567890123'),'-1234567890123');
  assert.equal(cpf('1234567890123'),'1234567890123');
  assert.throws(() => cpf('12345678901234'),ApiError);
  assert.throws(() => cpf('123x'),ApiError);
});
test('matrícula oficial tem no máximo sete caracteres',() => {
  assert.equal(keyValue('estudantes','E123456'),'E123456');
  assert.throws(() => keyValue('estudantes','E1234567'),ApiError);
});
test('usuário exige nome e preserva arrays e nullable',async () => {
  await assert.rejects(validate('usuarios',{ cpf: '1' }));
  await assert.rejects(validate('usuarios',{ cpf: '1', nome: 'A', email: 'a@ufs.br' }));
  const user = await validate('usuarios',{ cpf: '1', nome: 'A', email: ['a@ufs.br'], telefone: null });
  assert.deepEqual(user.email,['a@ufs.br']);
  assert.equal(user.telefone,null);
  assert.equal((await validate('usuarios',{ cpf: '2', nome: '' })).nome,'');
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
});
test('PUT preserva senha ausente; leitura nunca expõe senha ou campos internos',async () => {
  const user = await validate('usuarios',{ cpf: '1', nome: 'Novo' },{ cpf: '1', nome: 'Anterior', senha: 'valor' });
  assert.equal(user.senha,'valor');
  assert.deepEqual(present({ _id: 'id', __v: 1, nome: 'A', senha: 'valor' }),{ nome: 'A' });
});

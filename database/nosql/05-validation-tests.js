/* Run after seed. Temporary probes are removed even when an assertion fails. */
const { randomUUID } = require('node:crypto');
async function expectRejected(collection,document,code) {
  const probe = { ...document, _id: `__validation_${randomUUID()}` };
  let failed = false;
  let inserted = false;
  try { await db.getCollection(collection).insertOne(probe); inserted = true; }
  catch (error) { failed = true; assert.eq(code,error.code,error.message); }
  finally { if (inserted) await db.getCollection(collection).deleteOne({ _id: probe._id }); }
  assert(failed,`A inserção inválida em ${collection} deveria falhar.`);
}
await expectRejected('cursos',{ _id: '__test_missing_nome', idcurso: -2147483647, turno: 'Matutino' },121);
await expectRejected('cursos',{ _id: '__test_invalid_turno', idcurso: -2147483647, nome: 'Teste', turno: 'Integral' },121);
await expectRejected('estudantes',{ _id: '__test_long_key', mat_estudante: '12345678' },121);
const student = await db.estudantes.findOne();
if (student) await expectRejected('estudantes',{ _id: '__test_duplicate', mat_estudante: student.mat_estudante },11000);
await expectRejected('turmas',{ _id: '__test_duplicate_student', id_turma: -2147483647, cod_disc: 'COMP0196', professores: [], matriculas: [{ mat_estudante: 'E101', nota: 5 },{ mat_estudante: 'E101', nota: null }] },121);
await expectRejected('professores',{ _id: '__test_invalid_enum', mat_professor: 'ZT12345', formacao: 'Pós-doutorado' },121);
print('Validators e índices: provas negativas aprovadas.');
print('Referência inexistente: testar pela API com npm test -w @ufs/api-nosql (integração requer MONGO_TEST_URI). MongoDB não possui FK nativa.');

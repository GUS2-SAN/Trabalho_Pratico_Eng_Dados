/* Read-only audit. Writes through Mongo shell must be audited because Mongo has no native FK. */
let failures = 0;
async function check(collection,field,target,key,optional=true) {
  for (const document of await db.getCollection(collection).find().toArray()) {
    const value = document[field];
    if ((value === null || value === undefined) && optional) continue;
    if (!await db.getCollection(target).findOne({ [key]: value })) { failures++; print(`Órfão: ${collection}.${field}=${JSON.stringify(value)}`); }
  }
}
await check('professores','cpf','usuarios','cpf');
await check('professores','departamento','departamentos','cod_depto');
await check('departamentos','chefe','professores','mat_professor');
await check('estudantes','cpf','usuarios','cpf');
await check('vinculos','mat_estudante','estudantes','mat_estudante');
await check('vinculos','curso','cursos','idcurso');
await check('planos','id_projeto','projetos','id_projeto');
await check('planos','mat_professor','professores','mat_professor');
await check('planos','mat_estudante','estudantes','mat_estudante',false);
await check('disciplinas','pre_req','disciplinas','cod_disc');
await check('disciplinas','depto_responsavel','departamentos','cod_depto');
await check('turmas','cod_disc','disciplinas','cod_disc',false);
for (const turma of await db.turmas.find().toArray()) {
  if (turma.ano !== null && turma.ano !== undefined && turma.semestre !== null && turma.semestre !== undefined && !await db.semestres.findOne({ ano: turma.ano, semestre: turma.semestre })) { failures++; print(`Semestre órfão: turma ${turma.id_turma}`); }
  for (const professor of turma.professores || []) if (!await db.professores.findOne({ mat_professor: professor })) { failures++; print(`Professor órfão: turma ${turma.id_turma}, ${professor}`); }
  for (const inscricao of turma.matriculas || []) if (!await db.estudantes.findOne({ mat_estudante: inscricao.mat_estudante })) { failures++; print(`Estudante órfão: turma ${turma.id_turma}, ${inscricao.mat_estudante}`); }
}
assert.eq(0,failures,'Existem referências quebradas. Corrija antes da carga do DW.');
print('Integridade referencial auditada: zero órfãos.');

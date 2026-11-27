/* Read-only audit. Writes through Mongo shell must be audited because Mongo has no native FK. */
let failures = 0;
function check(collection,field,target,key,optional=true) {
  for (const document of db.getCollection(collection).find().toArray()) {
    const value = document[field];
    if ((value === null || value === undefined) && optional) continue;
    if (!db.getCollection(target).findOne({ [key]: value })) { failures++; print(`Órfão: ${collection}.${field}=${JSON.stringify(value)}`); }
  }
}
check('professores','cpf','usuarios','cpf');
check('professores','departamento','departamentos','cod_depto');
check('departamentos','chefe','professores','mat_professor');
check('estudantes','cpf','usuarios','cpf');
check('vinculos','mat_estudante','estudantes','mat_estudante');
check('vinculos','curso','cursos','idcurso');
check('planos','id_projeto','projetos','id_projeto');
check('planos','mat_professor','professores','mat_professor');
check('planos','mat_estudante','estudantes','mat_estudante',false);
check('disciplinas','pre_req','disciplinas','cod_disc');
check('disciplinas','depto_responsavel','departamentos','cod_depto');
check('turmas','cod_disc','disciplinas','cod_disc',false);
for (const turma of db.turmas.find().toArray()) {
  if (turma.ano !== null && turma.ano !== undefined && turma.semestre !== null && turma.semestre !== undefined && !db.semestres.findOne({ ano: turma.ano, semestre: turma.semestre })) { failures++; print(`Semestre órfão: turma ${turma.id_turma}`); }
  for (const professor of turma.professores || []) if (!db.professores.findOne({ mat_professor: professor })) { failures++; print(`Professor órfão: turma ${turma.id_turma}, ${professor}`); }
  for (const inscricao of turma.matriculas || []) if (!db.estudantes.findOne({ mat_estudante: inscricao.mat_estudante })) { failures++; print(`Estudante órfão: turma ${turma.id_turma}, ${inscricao.mat_estudante}`); }
}
assert.eq(0,failures,'Existem referências quebradas. Corrija antes da carga do DW.');
print('Integridade referencial auditada: zero órfãos.');

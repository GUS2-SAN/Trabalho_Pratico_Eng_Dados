/* seed-data.json is generated from the unchanged official SQL, not fake data. */
const fs = require('fs');
const seed = JSON.parse(fs.readFileSync(`${process.env.NOSQL_SCRIPTS_DIR || 'database/nosql'}/seed-data.json`,'utf8'));
const naturalKeys = { usuarios: ['cpf'], professores: ['mat_professor'], departamentos: ['cod_depto'], cursos: ['idcurso'], estudantes: ['mat_estudante'], vinculos: ['idvinculo'], projetos: ['id_projeto'], planos: ['mat_estudante','ano'], disciplinas: ['cod_disc'], semestres: ['ano','semestre'], salas: ['id_sala'], horarios: ['id_horario'], turmas: ['id_turma'], alocacoes: ['id_turma','id_horario'] };
for (const [name,documents] of Object.entries(seed.collections)) {
  for (const raw of documents) {
    const document = Object.fromEntries(Object.entries(raw).map(([key,value]) => [key,key.startsWith('data_') && value !== null ? new Date(`${value}T00:00:00.000Z`) : value]));
    const filter = Object.fromEntries(naturalKeys[name].map(key => [key,document[key]]));
    await db.getCollection(name).replaceOne(filter,document,{ upsert: true });
  }
}
for (const [name,key] of [['cursos','idcurso'],['vinculos','idvinculo']]) {
  const maximum = Math.max(0,(await db.getCollection(name).find().sort({ [key]: -1 }).limit(1).toArray())[0]?.[key] ?? 0);
  await db.counters.updateOne({ _id: name },{ $max: { value: maximum } },{ upsert: true });
}
print(`Seed oficial aplicado. SQL SHA256: ${seed.source_sha256}`);

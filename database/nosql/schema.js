/* Shared mongosh definitions. Execute through 01..05 or reset.js from repository root. */
globalThis.ufsCollections = ['usuarios','professores','departamentos','cursos','estudantes','vinculos','projetos','planos','disciplinas','semestres','salas','horarios','turmas','alocacoes','counters'];
{
  const str = (max) => ({ bsonType: ['string','null'], ...(max ? { maxLength: max } : {}) });
  const reqstr = (max) => ({ bsonType: 'string', ...(max ? { maxLength: max } : {}) });
  const integer = (nullable = true) => ({ bsonType: nullable ? ['int','long','null'] : ['int','long'], minimum: -2147483648, maximum: 2147483647 });
  const smallint = (nullable = true) => ({ ...integer(nullable), minimum: -32768, maximum: 32767 });
  const numeric = { bsonType: ['int','long','double','decimal','null'] };
  const date = { bsonType: ['date','null'] };
  const cpf = { bsonType: ['string','null'], pattern: '^(0|-?[1-9][0-9]{0,12})$' };
  const enumeration = (values,nullable=true) => ({ enum: nullable ? [...values,null] : values });
  const schema = (required,properties) => ({ $jsonSchema: { bsonType: 'object', required, additionalProperties: false, properties: { _id: {}, ...properties } } });
  globalThis.ufsValidators = {
    usuarios: schema(['cpf','nome'],{ cpf: { ...cpf, bsonType: 'string' }, nome: reqstr(100), data_nascimento: date, email: { bsonType: ['array','null'], items: str() }, telefone: { bsonType: ['array','null'], items: str() }, login: str(45), senha: str(32) }),
    professores: schema(['mat_professor'],{ mat_professor: reqstr(7), cpf, departamento: str(5), formacao: enumeration(['Graduação','Especialização','Mestrado','Doutorado']), data_admissao: date, tipo_jornada_trabalho: enumeration(['20h','40h','DE']), salario: numeric }),
    departamentos: schema(['cod_depto','nome'],{ cod_depto: reqstr(5), nome: reqstr(50), chefe: str(7), orcamento: { ...numeric, minimum: 0, exclusiveMinimum: true }, comissal: numeric }),
    cursos: schema(['idcurso','nome','turno'],{ idcurso: integer(false), nome: reqstr(100), grau: enumeration(['Bacharelado','Licenciatura Plena']), turno: enumeration(['Matutino','Vespertino','Noturno','Turno Indefinido'],false), campus: str(100), nivel: enumeration(['Graduação','Mestrado','Doutorado','Lato']) }),
    estudantes: schema(['mat_estudante'],{ mat_estudante: reqstr(7), cpf, mc: { ...integer(), minimum: -99, maximum: 99 }, ano_ingresso: integer() }),
    vinculos: schema(['idvinculo'],{ idvinculo: integer(false), mat_estudante: str(7), curso: integer(), data_entrada: date, status: enumeration(['Ativo','Cancelada','Formando','Graduado']), data_saida: date }),
    projetos: schema(['id_projeto'],{ id_projeto: integer(false), descricao: str() }),
    planos: schema(['mat_estudante','ano'],{ id_projeto: integer(), mat_professor: str(7), mat_estudante: reqstr(7), ano: integer(false) }),
    disciplinas: schema(['cod_disc','nome'],{ cod_disc: reqstr(8), nome: reqstr(40), pre_req: str(8), creditos: { ...smallint(), minimum: 1, maximum: 11 }, depto_responsavel: str(5) }),
    semestres: schema(['ano','semestre'],{ ano: smallint(false), semestre: smallint(false), data_inicio: date, data_fom: date }),
    salas: schema(['id_sala'],{ id_sala: integer(false), descricao: str() }),
    horarios: schema(['id_horario','dia','slot'],{ id_horario: integer(false), dia: reqstr(15), slot: smallint(false) }),
    alocacoes: schema(['id_turma','id_horario'],{ id_turma: integer(false), id_horario: integer(false), id_sala: integer() }),
    turmas: { $and: [
      schema(['id_turma','cod_disc','professores','matriculas'],{ id_turma: integer(false), cod_disc: reqstr(8), numero: integer(), ano: smallint(), semestre: smallint(), professores: { bsonType: 'array', uniqueItems: true, items: reqstr(7) }, matriculas: { bsonType: 'array', items: { bsonType: 'object', required: ['mat_estudante'], additionalProperties: false, properties: { mat_estudante: reqstr(7), nota: numeric } } } }),
      { $expr: { $eq: [ { $size: { $ifNull: ['$matriculas',[]] } }, { $size: { $setUnion: [{ $map: { input: { $ifNull: ['$matriculas',[]] }, as: 'm', in: '$$m.mat_estudante' } },[]] } } ] } }
    ] },
    counters: schema(['_id','value'],{ value: { bsonType: ['int','long'], minimum: 0 } })
  };
}

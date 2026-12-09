import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Generates native Hop metadata. It does not run the ETL or call a shell from Hop.
const project = fileURLToPath(new URL('../../', import.meta.url));
const checkOnly = process.argv.includes('--check');
const stagedOnly = process.argv.includes('--staging-only');
const outputs = new Map();
const x = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
const tag = (name, value = '') => `<${name}>${x(value)}</${name}>`;
const json = (name, value) => outputs.set(name, `${JSON.stringify(value, null, 2)}\n`);
const variable = name => '${' + name + '}';

function transform(name, type, settings, column = 0, row = 0) {
  return `<transform>${tag('name', name)}${tag('type', type)}<description/><distribute>Y</distribute><copies>1</copies><partitioning><method>none</method><schema_name/></partitioning>${settings}<attributes/><GUI>${tag('xloc', 100 + column * 260)}${tag('yloc', 100 + row * 140)}<draw>Y</draw></GUI></transform>`;
}

function pipeline(name, transforms, connections = []) {
  const hops = connections.map(([from, to]) => `<hop>${tag('from', from)}${tag('to', to)}<enabled>Y</enabled></hop>`).join('');
  outputs.set(`etl/pipelines/${name}.hpl`, `<?xml version="1.0" encoding="UTF-8"?>\n<pipeline><info>${tag('name', name)}${tag('description', 'Trabalho prático UFS — integração nativa Apache Hop')}<pipeline_type>Normal</pipeline_type><parameters/><size_rowset>10000</size_rowset><sleep_time_empty>50</sleep_time_empty><sleep_time_full>50</sleep_time_full><unique_connections>N</unique_connections><feedback_shown>Y</feedback_shown><feedback_size>50000</feedback_size><using_thread_priorities>N</using_thread_priorities><shared_objects_file/><capture_transform_performance>N</capture_transform_performance><attributes/></info><notepads/><order>${hops}</order>${transforms.join('')}<transform_error_handling/><attributes/></pipeline>\n`);
}

function stageOutput(name, column, row) {
  const fields = ['fonte', 'entidade', 'payload'].map(field => `<field>${tag('column_name', field)}${tag('stream_name', field)}</field>`).join('');
  return transform(name, 'TableOutput', '<connection>DW</connection><schema>dw</schema><table>staging_raw</table><commit>1000</commit><truncate>N</truncate><ignore_errors>N</ignore_errors><use_batch>Y</use_batch><specify_fields>Y</specify_fields><auto_update_table_structure>N</auto_update_table_structure><partitioning_enabled>N</partitioning_enabled><partitioning_daily>N</partitioning_daily><partitioning_monthly>N</partitioning_monthly><tablename_in_field>N</tablename_in_field><tablename_in_table>N</tablename_in_table><return_keys>N</return_keys><fields>' + fields + '</fields>', column, row);
}

function constants(name, source, entity, column, row) {
  const fields = Object.entries({ fonte: source, entidade: entity }).map(([field, value]) => `<field>${tag('name', field)}<type>String</type><length>-1</length><precision>-1</precision><format/><currency/><decimal/><group/>${tag('nullif', value)}<set_empty_string>N</set_empty_string></field>`).join('');
  return transform(name, 'Constant', `<fields>${fields}</fields>`, column, row);
}

function sqlPipeline(name, sql) {
  const atomic = `BEGIN;\n${sql}\nCOMMIT;`;
  pipeline(name, [transform(`Executar ${name}`, 'ExecSql', '<connection>DW</connection><execute_each_row>N</execute_each_row><single_statement>Y</single_statement><replace_variables>N</replace_variables><set_params>N</set_params><quoteString>N</quoteString><sql_from_file/>' + tag('sql', atomic) + '<arguments/>')]);
}

sqlPipeline('stg_clear', 'DELETE FROM dw.staging_raw;');
const postgresEntities = ['usuario', 'professor', 'departamento', 'curso', 'estudante', 'vinculo', 'projeto', 'plano', 'disciplina', 'semestre', 'sala', 'horario', 'turma', 'leciona', 'alocacao', 'cursa'];
const postgresSql = postgresEntities.map(entity => {
  // The academic password does not participate in analytics or staging.
  const table = entity === 'usuario' ? '(SELECT cpf,nome FROM universidade.usuario)' : `universidade.${entity}`;
  return `SELECT 'RELACIONAL'::text AS fonte, '${entity}'::text AS entidade, row_to_json(s)::text AS payload FROM ${table} s`;
}).join('\nUNION ALL\n') + "\nUNION ALL\nSELECT 'RELACIONAL'::text, '_extracao'::text, '{\"completa\":true}'::text";
pipeline('stg_postgres', [
  transform('Extrair PostgreSQL', 'TableInput', '<connection>PG_SOURCE</connection><execute_each_row>N</execute_each_row><variables_active>N</variables_active><limit>0</limit><lookup/>' + tag('sql', postgresSql)),
  stageOutput('Gravar staging PostgreSQL', 1, 0),
], [['Extrair PostgreSQL', 'Gravar staging PostgreSQL']]);

const mongoCollections = {
  usuarios: 'usuario', professores: 'professor', departamentos: 'departamento', cursos: 'curso',
  estudantes: 'estudante', vinculos: 'vinculo', projetos: 'projeto', planos: 'plano',
  disciplinas: 'disciplina', semestres: 'semestre', salas: 'sala', horarios: 'horario',
  turmas: 'turma', alocacoes: 'alocacao',
};
const mongoTransforms = [];
const mongoHops = [];
Object.entries(mongoCollections).forEach(([collection, entity], row) => {
  const input = `Ler MongoDB ${collection}`;
  const source = `Origem MongoDB ${entity}`;
  const output = `Staging MongoDB ${entity}`;
  mongoTransforms.push(transform(input, 'MongoDbInput', tag('connection', variable('MONGO_CONNECTION')) + tag('collection', collection) + '<json_field_name>payload</json_field_name><fields_name>{"senha":0}</fields_name><json_query>{}</json_query><output_json>Y</output_json><query_is_pipeline>N</query_is_pipeline><execute_for_each_row>N</execute_for_each_row><mongo_fields/>', 0, row));
  mongoTransforms.push(constants(source, 'MONGODB', entity, 1, row), stageOutput(output, 2, row));
  mongoHops.push([input, source], [source, output]);
});
pipeline('stg_mongo', mongoTransforms, mongoHops);

// Layout is versioned independently of downloaded data and its volatile manifest.
const manifest = JSON.parse(readFileSync(resolve(project, 'etl/config/csv-layout.json'), 'utf8'));
const csvTransforms = [];
const csvHops = [];
for (const [row, file] of manifest.entries()) {
  if (!Array.isArray(file.headers) || !file.headers.length) throw new Error(`Cabeçalho ausente: ${file.file}`);
  for (const field of file.headers) if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(field)) throw new Error(`Campo CSV não suportado pelo JavaScript Hop: ${field}`);
  const input = `Ler CSV ${file.file}`;
  const serialize = `Serializar ${file.file}`;
  const origin = `Origem ${file.file}`;
  const output = `Staging CSV ${file.file}`;
  const fields = file.headers.map(field => `<field>${tag('name', field)}<type>String</type><format/><currency/><decimal/><group/><length>-1</length><precision>-1</precision><trim_type>none</trim_type></field>`).join('');
  csvTransforms.push(transform(input, 'CSVInput', tag('filename', `${variable('CSV_DIR')}/${file.file}`) + '<filename_field/><include_filename>N</include_filename><rownum_field/><header>Y</header>' + tag('separator', file.delimiter) + '<enclosure>&quot;</enclosure><buffer_size>50000</buffer_size><lazy_conversion>N</lazy_conversion><add_filename_result>N</add_filename_result><parallel>N</parallel><encoding>UTF-8</encoding><newline_possible>Y</newline_possible><fields>' + fields + '</fields>', 0, row));
  const properties = file.headers.map(field => `${JSON.stringify(field)}: ${field} == null ? null : String(${field})`).join(',\n');
  const script = `var documentCsv = {\n${properties}\n};\nvar pipeline_Status = CONTINUE_PIPELINE;\n` + (file.entity === 'turma' ? 'var anoCsv = Number(documentCsv.ano);\nif (!(anoCsv >= 2020 && anoCsv <= 2026)) pipeline_Status = SKIP_PIPELINE;\n' : '') + 'var payload = JSON.stringify(documentCsv);';
  csvTransforms.push(transform(serialize, 'ScriptValueMod', '<compatibility_mode>N</compatibility_mode><optimizationLevel>9</optimizationLevel><fields><field><name>payload</name><rename>payload</rename><type>String</type><length>-1</length><precision>-1</precision><replace>N</replace></field></fields><jsScripts><jsScript><jsScript_name>JSON canônico</jsScript_name><jsScript_type>0</jsScript_type>' + tag('jsScript_script', script) + '</jsScript></jsScripts>', 1, row));
  csvTransforms.push(constants(origin, 'CSV_UFS', file.entity, 2, row), stageOutput(output, 3, row));
  csvHops.push([input, serialize], [serialize, origin], [origin, output]);
}
pipeline('stg_csv', csvTransforms, csvHops);

const loading = ['dim_departamento', 'dim_professor', 'dim_disciplina', 'dim_semestre', 'fato_turma'];
if (!stagedOnly) {
  for (const name of loading) {
    const sqlFile = resolve(project, `warehouse/load-${name}.sql`);
    if (!existsSync(sqlFile)) throw new Error(`Crie ${sqlFile} antes de gerar a carga completa. --staging-only gera somente extrações.`);
    sqlPipeline(name, readFileSync(sqlFile, 'utf8'));
  }
}

const workflowSteps = ['stg_clear', 'stg_postgres', 'stg_mongo', 'stg_csv', ...loading];
if (!stagedOnly) {
  const actions = ['<action><name>Start</name><type>SPECIAL</type><description/><repeat>N</repeat><schedulerType>0</schedulerType><intervalSeconds>0</intervalSeconds><intervalMinutes>60</intervalMinutes><DayOfMonth>1</DayOfMonth><weekDay>1</weekDay><minutes>0</minutes><hour>12</hour><parallel>N</parallel><xloc>80</xloc><yloc>100</yloc></action>'];
  const hops = [];
  let previous = 'Start';
  for (const [index, name] of workflowSteps.entries()) {
    actions.push(`<action>${tag('name', name)}<type>PIPELINE</type><description/>${tag('filename', `${variable('PROJECT_HOME')}/etl/pipelines/${name}.hpl`)}<run_configuration>local</run_configuration><wait_until_finished>Y</wait_until_finished><params_from_previous>N</params_from_previous><exec_per_row>N</exec_per_row><clear_rows>Y</clear_rows><clear_files>Y</clear_files><set_logfile>N</set_logfile><parameters><pass_all_parameters>Y</pass_all_parameters></parameters><parallel>N</parallel>${tag('xloc', 260 + (index % 4) * 230)}${tag('yloc', 100 + Math.floor(index / 4) * 180)}</action>`);
    hops.push(`<hop>${tag('from', previous)}${tag('to', name)}<enabled>Y</enabled><evaluation>Y</evaluation>${tag('unconditional', previous === 'Start' ? 'Y' : 'N')}</hop>`);
    previous = name;
  }
  // Stop on any failed pipeline; dimensions and fact never run after an extraction error.
  actions.push('<action><name>Abortar carga</name><type>ABORT</type><message>Falha na carga UFS. Corrija a etapa indicada no log e execute novamente.</message><parallel>N</parallel><xloc>300</xloc><yloc>700</yloc></action>');
  for (const name of workflowSteps) hops.push(`<hop>${tag('from', name)}<to>Abortar carga</to><enabled>Y</enabled><evaluation>N</evaluation><unconditional>N</unconditional></hop>`);
  outputs.set('etl/workflows/carga-completa.hwf', `<?xml version="1.0" encoding="UTF-8"?>\n<workflow><name>carga-completa</name><description>PostgreSQL, MongoDB e CSV UFS: staging, dimensões e fato</description><extended_description/><workflow_version>1.0</workflow_version><workflow_status>0</workflow_status><parameters/><actions>${actions.join('')}</actions><hops>${hops.join('')}</hops><notepads/><attributes/></workflow>\n`);
}

function postgresConnection(name, prefix) {
  return { name, rdbms: { POSTGRESQL: {
    pluginId: 'POSTGRESQL', pluginName: 'PostgreSQL', accessType: 0,
    hostname: variable(`${prefix}_HOST`), port: variable(`${prefix}_PORT`),
    databaseName: variable(prefix === 'PG_SOURCE' ? 'PG_SOURCE_DB' : `${prefix}_DATABASE`), username: variable(`${prefix}_USER`), password: variable(`${prefix}_PASSWORD`),
    manualUrl: '', attributes: {
      QUOTE_ALL_FIELDS: 'N', FORCE_IDENTIFIERS_TO_LOWERCASE: 'N', FORCE_IDENTIFIERS_TO_UPPERCASE: 'N',
      'EXTRA_OPTION_POSTGRESQL.sslmode': variable(`${prefix}_SSLMODE`),
      'EXTRA_OPTION_POSTGRESQL.sslrootcert': variable(`${prefix}_SSL_CA`),
      'EXTRA_OPTION_POSTGRESQL.connectTimeout': '10', 'EXTRA_OPTION_POSTGRESQL.socketTimeout': '300',
      'EXTRA_OPTION_POSTGRESQL.tcpKeepAlive': 'true',
      'EXTRA_OPTION_POSTGRESQL.options': '-c tcp_keepalives_idle=60 -c tcp_keepalives_interval=30 -c tcp_keepalives_count=5',
    },
  } } };
}
json('etl/config/metadata/rdbms/PG_SOURCE.json', postgresConnection('PG_SOURCE', 'PG_SOURCE'));
json('etl/config/metadata/rdbms/DW.json', postgresConnection('DW', 'DW'));
for (const [name, connectionType] of [['mongo', 'STANDARD'], ['mongo-tls', 'STANDARD'], ['mongo-atlas', 'SRV']]) {
  json(`etl/config/metadata/mongodb-connection/${name}.json`, {
    name, connectionType, hostname: variable('MONGO_HOST'), port: variable('MONGO_PORT'),
    dbName: variable('MONGO_DATABASE'), authenticationDatabaseName: variable('MONGO_AUTH_DATABASE'),
    authenticationUser: variable('MONGO_USER'), authenticationPassword: variable('MONGO_PASSWORD'),
    authenticationMechanism: 'SCRAM_SHA_256', readPreference: 'PRIMARY',
    connectTimeoutMs: '10000', socketTimeoutMs: '120000', journaled: true,
    usingAllReplicaSetMembers: false, usingSslSocketFactory: name !== 'mongo',
    appName: 'ufs-engenharia-dados',
  });
}
json('etl/config/metadata/pipeline-run-configuration/local.json', {
  name: 'local', description: 'Apache Hop Native Local — UFS', defaultSelection: true,
  engineRunConfiguration: { Local: { safe_mode: true, rowset_size: '10000', feedback_size: '50000', sample_size: '100', sample_type_in_gui: 'Last', show_feedback: true, gather_metrics: true, topo_sort: false } }, configurationVariables: [],
});
json('etl/config/metadata/workflow-run-configuration/local.json', {
  name: 'local', description: 'Ordem sequencial com interrupção em erro', defaultSelection: true,
  engineRunConfiguration: { Local: { safe_mode: true } },
});
json('etl/config/project-config.json', {
  metadataBaseFolder: '${PROJECT_HOME}/etl/config/metadata',
  unitTestsBasePath: '${PROJECT_HOME}/etl', dataSetsCsvFolder: '${PROJECT_HOME}/etl/data',
  enforcingExecutionInHome: true,
  config: { variables: [] },
});

let mismatches = 0;
for (const [filename, content] of outputs) {
  const destination = resolve(project, filename);
  if (checkOnly) {
    if (!existsSync(destination) || readFileSync(destination, 'utf8') !== content) { console.error(`Artefato Hop desatualizado: ${filename}`); mismatches++; }
  } else {
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, content, 'utf8');
  }
}
if (mismatches) process.exitCode = 1;
else console.log(`${outputs.size} artefatos Hop ${checkOnly ? 'verificados' : 'gerados'} (${stagedOnly ? 'somente staging' : 'workflow completo'}).`);

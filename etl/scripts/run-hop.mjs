import { config as dotenv } from 'dotenv';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { spawn } from 'node:child_process';
import { delimiter, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'csv-parse/sync';

const root = fileURLToPath(new URL('../../', import.meta.url));
dotenv({ path: resolve(root, '.env'), quiet: true });

export function parseMongoUri(uri) {
  const match = /^(mongodb(?:\+srv)?):\/\/(?:([^@/?#]*)@)?([^/?#]+)(?:\/([^?]*))?(?:\?(.*))?$/.exec(uri);
  if (!match) throw new Error('MONGO_URI inválida. Use mongodb:// ou mongodb+srv://.');
  const [, protocol, credentials, authority, database, query] = match;
  const params = new URLSearchParams(query);
  const credentialSeparator = credentials?.indexOf(':') ?? -1;
  const user = credentials === undefined ? '' : decodeURIComponent(credentialSeparator < 0 ? credentials : credentials.slice(0, credentialSeparator));
  const password = credentials === undefined || credentialSeparator < 0 ? '' : decodeURIComponent(credentials.slice(credentialSeparator + 1));
  let host = authority;
  let port = '';
  if (protocol === 'mongodb' && !authority.includes(',')) {
    const address = new URL(`mongodb://${authority}`);
    host = address.hostname;
    port = address.port || '27017';
  }
  const tls = ['true', '1'].includes(params.get('tls') ?? params.get('ssl') ?? '');
  return {
    MONGO_HOST: host, MONGO_PORT: port, MONGO_DATABASE: decodeURIComponent(database || 'universidade'),
    MONGO_USER: user, MONGO_PASSWORD: password,
    MONGO_AUTH_DATABASE: params.get('authSource') || decodeURIComponent(database || 'admin'),
    MONGO_CONNECTION: protocol === 'mongodb+srv' ? 'mongo-atlas' : tls ? 'mongo-tls' : 'mongo',
  };
}

export async function preflightCsv(directory) {
  const layout = JSON.parse(await readFile(resolve(root, 'etl/config/csv-layout.json'), 'utf8'));
  for (const spec of layout) {
    const filename = resolve(directory, spec.file);
    if (!existsSync(filename)) throw new Error(`CSV obrigatório ausente: ${spec.file}. Execute npm run etl:download ou configure CSV_DIR.`);
    const input = createReadStream(filename, { encoding: 'utf8' });
    const reader = createInterface({ input, crlfDelay: Infinity });
    let header;
    try { for await (const line of reader) { header = line; break; } } finally { reader.close(); input.destroy(); }
    const actual = parse(header ?? '', { bom: true, delimiter: spec.delimiter, skip_empty_lines: true })[0];
    if (!actual || JSON.stringify(actual) !== JSON.stringify(spec.headers)) throw new Error(`Cabeçalho divergente em ${spec.file}. Atualize o layout e regenere os pipelines antes da carga.`);
  }
  return layout.length;
}

export async function launchHop({ environment = process.env, file = resolve(root, 'etl/workflows/carga-completa.hwf'), checkOnly = false } = {}) {
  const hopHome = environment.HOP_HOME && resolve(environment.HOP_HOME);
  if (!hopHome || !existsSync(join(hopHome, 'lib/core'))) throw new Error('Configure HOP_HOME para a pasta instalada do Apache Hop (Java 21 ou superior).');
  const mongoPlugin = join(hopHome, 'plugins/tech/mongodb');
  if (!existsSync(mongoPlugin) || !(await readdir(mongoPlugin)).some(name => /^hop-tech-mongodb.*\.jar$/.test(name))) {
    throw new Error('Plugin MongoDB do Hop ausente. No diretório HOP_HOME execute: hop marketplace install hop-tech-mongodb; depois execute a carga novamente.');
  }
  const env = {
    ...environment,
    PG_SOURCE_HOST: 'localhost', PG_SOURCE_PORT: '5432', PG_SOURCE_DB: 'universidade', PG_SOURCE_USER: 'ufs', PG_SOURCE_PASSWORD: '',
    DW_HOST: 'localhost', DW_PORT: '5433', DW_DATABASE: 'universidade_dw', DW_USER: 'ufs_etl', DW_PASSWORD: '',
    ...parseMongoUri(environment.MONGO_URI || 'mongodb://localhost:27017/universidade'),
    ...Object.fromEntries(Object.entries(environment).filter(([, value]) => value !== undefined)),
    PROJECT_HOME: root,
    CSV_DIR: resolve(root, environment.CSV_DIR || 'etl/data'),
    PG_SOURCE_SSLMODE: environment.PG_SOURCE_SSLMODE || (environment.PG_SOURCE_SSL === 'true' ? 'verify-full' : 'disable'),
    DW_SSLMODE: environment.DW_SSLMODE || (environment.DW_SSL === 'true' ? 'verify-full' : 'disable'),
    PG_SOURCE_SSL_CA: environment.PG_SOURCE_SSL_CA || '', DW_SSL_CA: environment.DW_SSL_CA || '',
  };
  const count = await preflightCsv(env.CSV_DIR);
  if (checkOnly) { console.log(`Pré-carga verificada: Hop, plugin MongoDB e ${count} CSVs com cabeçalhos oficiais.`); return 0; }
  const configDirectory = resolve(root, '.cache/hop-launch');
  await mkdir(configDirectory, { recursive: true });
  // This local configuration contains paths only; credentials remain in the child environment.
  await writeFile(join(configDirectory, 'hop-config.json'), JSON.stringify({ projectsConfig: {
    enabled: true, projectMandatory: true, defaultProject: 'ufs',
    projectConfigurations: [{ projectName: 'ufs', projectHome: root, configFilename: 'etl/config/project-config.json' }],
  } }, null, 2));
  const swt = process.platform === 'win32' ? 'win64' : `${process.platform === 'darwin' ? 'osx' : 'linux'}/${process.arch === 'arm64' ? 'arm64' : 'x86_64'}`;
  const classpath = [join(hopHome, 'lib/core/*'), join(hopHome, `lib/swt/${swt}/*`)].join(delimiter);
  const javaHome = environment.HOP_JAVA_HOME || environment.JAVA_HOME;
  const java = javaHome ? join(javaHome, 'bin', process.platform === 'win32' ? 'java.exe' : 'java') : 'java';
  const args = [
    '-Xmx1024m', '-Dfile.encoding=UTF-8', '-Dstdout.encoding=UTF-8', '-Dstderr.encoding=UTF-8', '-cp', classpath,
    `-DHOP_PLUGIN_BASE_FOLDERS=${join(hopHome, 'plugins')}`,
    `-DHOP_CONFIG_FOLDER=${configDirectory}`, `-DHOP_AUDIT_FOLDER=${join(configDirectory, 'audit')}`,
    '-DHOP_PLATFORM_RUNTIME=Run', '-DHOP_IMPORT_ENVIRONMENT_VARIABLES=Y',
    'org.apache.hop.run.HopRun',
    '--project=ufs', `--file=${file}`, '--runconfig=local', '--level=BASIC',
  ];
  const secrets = [...new Set([env.PG_SOURCE_PASSWORD, env.DW_PASSWORD, env.MONGO_PASSWORD, env.MONGO_URI].filter(Boolean))].sort((a, b) => b.length - a.length);
  const sanitize = text => secrets.reduce((result, secret) => result.replaceAll(secret, '[redigido]'), text);
  console.log(`Apache Hop: carga nativa com ${count} CSVs; PostgreSQL, MongoDB e DW configurados.`);
  return await new Promise((resolveCode, reject) => {
    const child = spawn(java, args, { cwd: hopHome, env, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    for (const [stream, target] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
      let pending = '';
      stream.setEncoding('utf8');
      stream.on('data', chunk => {
        pending += chunk;
        const lines = pending.split('\n'); pending = lines.pop() ?? '';
        for (const line of lines) target.write(`${sanitize(line)}\n`);
      });
      stream.on('end', () => { if (pending) target.write(sanitize(pending)); });
    }
    child.on('error', error => reject(new Error(error.code === 'ENOENT' ? 'Java não encontrado. Configure JAVA_HOME ou HOP_JAVA_HOME.' : 'Não foi possível iniciar o Apache Hop.')));
    child.on('close', code => resolveCode(code ?? 1));
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  launchHop({ checkOnly: process.argv.includes('--check') }).then(code => { process.exitCode = code; }).catch(error => {
    console.error(error.message); process.exitCode = 1;
  });
}

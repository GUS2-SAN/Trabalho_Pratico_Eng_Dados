import { config as dotenv } from 'dotenv';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { spawn } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'csv-parse/sync';

const root = fileURLToPath(new URL('../../', import.meta.url));

export function parseMongoUri(uri) {
  if (typeof uri !== 'string' || uri.includes('#')) throw new Error('MONGO_URI inválida. Use mongodb:// ou mongodb+srv://.');
  const match = /^(mongodb(?:\+srv)?):\/\/(?:([^@/?#]*)@)?([^/?#]+)(?:\/([^?]*))?(?:\?(.*))?$/.exec(uri);
  if (!match) throw new Error('MONGO_URI inválida. Use mongodb:// ou mongodb+srv://.');
  const [, protocol, credentials, authority, database, query] = match;
  const params = new Map();
  const fixedOptions = new Map([
    ['authmechanism', 'SCRAM-SHA-256'], ['readpreference', 'primary'],
    ['connecttimeoutms', '10000'], ['sockettimeoutms', '120000'], ['appname', 'ufs-engenharia-dados'],
  ]);
  for (const [name, value] of new URLSearchParams(query)) {
    const key = name.toLowerCase();
    if (params.has(key)) throw new Error('MONGO_URI contém uma opção repetida.');
    if (!['authsource', 'tls', 'ssl'].includes(key) && !fixedOptions.has(key)) {
      throw new Error(`A opção ${/^[a-z][a-z0-9]*$/.test(key) ? key : 'informada'} de MONGO_URI não é representada pelos perfis Hop. Não será ignorada.`);
    }
    if (fixedOptions.has(key) && fixedOptions.get(key) !== value) throw new Error(`A opção ${key} diverge da configuração fixa dos perfis MongoDB do Hop.`);
    if (['tls', 'ssl'].includes(key) && !['true', 'false'].includes(value)) throw new Error('tls/ssl deve usar true ou false em MONGO_URI.');
    if (key === 'authsource' && !value) throw new Error('authSource não pode ser vazio em MONGO_URI.');
    params.set(key, value);
  }
  if (params.has('tls') && params.has('ssl')) throw new Error('Use somente um dos aliases tls ou ssl em MONGO_URI.');
  const credentialSeparator = credentials?.indexOf(':') ?? -1;
  let user, password, dbName;
  try {
    user = credentials === undefined ? '' : decodeURIComponent(credentialSeparator < 0 ? credentials : credentials.slice(0, credentialSeparator));
    password = credentials === undefined || credentialSeparator < 0 ? '' : decodeURIComponent(credentials.slice(credentialSeparator + 1));
    dbName = decodeURIComponent(database || 'universidade');
  } catch { throw new Error('MONGO_URI contém escape inválido.'); }
  if (authority.includes('@') || /[\/\\\0]/.test(dbName)) throw new Error('MONGO_URI contém host ou database inválido.');
  if (credentials !== undefined && !user) throw new Error('MONGO_URI contém usuário vazio.');
  let host = authority;
  let port = '';
  try {
    const addresses = authority.split(',').map(server => new URL(`mongodb://${server}`));
    if (addresses.some(address => !address.hostname || address.username || address.password)) throw new Error();
    if (protocol === 'mongodb+srv' && (addresses.length !== 1 || addresses[0].port)) throw new Error();
    if (protocol === 'mongodb' && addresses.length === 1) { host = addresses[0].hostname; port = addresses[0].port || '27017'; }
  } catch { throw new Error('MONGO_URI contém host ou porta inválido.'); }
  const tlsOption = params.get('tls') ?? params.get('ssl');
  if (protocol === 'mongodb+srv' && tlsOption === 'false') throw new Error('O perfil SRV do Hop exige TLS; tls=false não é representado.');
  if (protocol === 'mongodb+srv' && user && !params.has('authsource')) throw new Error('Informe authSource explicitamente na URI SRV: o launcher não infere opções de registros TXT DNS.');
  const tls = protocol === 'mongodb+srv' || tlsOption === 'true';
  return {
    MONGO_HOST: host, MONGO_PORT: port, MONGO_DATABASE: dbName,
    MONGO_USER: user, MONGO_PASSWORD: password,
    MONGO_AUTH_DATABASE: params.get('authsource') || (database ? dbName : 'admin'),
    MONGO_CONNECTION: protocol === 'mongodb+srv' ? 'mongo-atlas' : tls ? 'mongo-tls' : 'mongo',
  };
}

export function mongoEnvironment(environment) {
  const source = environment.HOP_MONGO_URI ? 'HOP_MONGO_URI' : 'MONGO_URI';
  const parsed = parseMongoUri(environment.HOP_MONGO_URI || environment.MONGO_URI || 'mongodb://localhost:27017/universidade');
  for (const [name, value] of Object.entries(parsed)) {
    if (environment[name] !== undefined && environment[name] !== value) throw new Error(`${name} conflita com ${source}. Configure uma única origem para os parâmetros MongoDB do launcher.`);
  }
  return parsed;
}

function jdkExecutable(name, environment) {
  const home = environment.HOP_JAVA_HOME || environment.JAVA_HOME;
  return home ? join(home, 'bin', process.platform === 'win32' ? `${name}.exe` : name) : name;
}

async function keytool(environment, args) {
  await new Promise((resolveCommand, reject) => {
    const child = spawn(jdkExecutable('keytool', environment), args, { env: environment, shell: false, windowsHide: true, stdio: 'ignore' });
    child.once('error', error => reject(new Error(error.code === 'ENOENT'
      ? 'keytool não encontrado. Configure HOP_JAVA_HOME ou JAVA_HOME para um JDK.'
      : 'Não foi possível iniciar keytool para preparar a CA MongoDB.')));
    child.once('close', code => code === 0 ? resolveCommand() : reject(new Error('keytool não conseguiu preparar o truststore da CA MongoDB.')));
  });
}

export async function prepareMongoTls(environment, directory, { checkOnly = false } = {}) {
  const empty = { javaArgs: [], cleanup: async () => {} };
  if (!environment.MONGO_TLS_CA) return empty;
  const profile = mongoEnvironment(environment).MONGO_CONNECTION;
  if (!['mongo-tls', 'mongo-atlas'].includes(profile)) throw new Error('MONGO_TLS_CA exige um perfil MongoDB com TLS ativo.');
  let pem;
  try { pem = await readFile(resolve(root, environment.MONGO_TLS_CA), 'utf8'); }
  catch { throw new Error('MONGO_TLS_CA deve indicar um arquivo PEM de CA pública legível.'); }
  if (/-----BEGIN [^-]*PRIVATE KEY-----/.test(pem)) throw new Error('MONGO_TLS_CA não pode conter chave privada.');
  const certificates = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) || [];
  let remainder = pem;
  for (const certificate of certificates) remainder = remainder.replace(certificate, '');
  if (!certificates.length || remainder.trim()) throw new Error('MONGO_TLS_CA deve conter somente certificados PEM de CA pública.');
  try {
    if (certificates.some(certificate => !new X509Certificate(certificate).ca)) throw new Error();
  } catch { throw new Error('MONGO_TLS_CA contém um certificado inválido ou que não é uma CA.'); }
  if (checkOnly) return empty;
  const base = resolve(directory);
  await mkdir(base, { recursive: true });
  const temporary = await mkdtemp(join(base, 'mongo-trust-'));
  // The generated directory must remain directly inside the caller's cache before cleanup.
  const cleanup = async () => {
    if (dirname(temporary) !== base) throw new Error('Diretório temporário do truststore inválido.');
    await rm(temporary, { recursive: true, force: true });
  };
  const truststore = join(temporary, 'mongo-ca.p12');
  const integrityPassword = 'ufs-public-ca-integrity'; // Public certificates only; this is not a database credential.
  try {
    for (const [index, certificate] of certificates.entries()) {
      const filename = join(temporary, `ca-${index}.pem`);
      await writeFile(filename, certificate, { mode: 0o600 });
      await keytool(environment, ['-importcert', '-noprompt', '-alias', `ufs-mongo-ca-${index}`, '-file', filename,
        '-keystore', truststore, '-storetype', 'PKCS12', '-storepass', integrityPassword]);
    }
    return { javaArgs: [`-Djavax.net.ssl.trustStore=${truststore}`, '-Djavax.net.ssl.trustStoreType=PKCS12',
      `-Djavax.net.ssl.trustStorePassword=${integrityPassword}`], cleanup };
  } catch (error) { await cleanup(); throw error; }
}

export async function preflightCsv(directory) {
  const layout = JSON.parse(await readFile(resolve(root, 'etl/config/csv-layout.json'), 'utf8'));
  let manifest;
  try { manifest = JSON.parse(await readFile(resolve(directory, 'manifest.json'), 'utf8')); }
  catch { throw new Error('manifest.json ausente ou inválido. Execute npm run etl:download antes da carga.'); }
  if (!Array.isArray(manifest)) throw new Error('Manifesto CSV deve ser uma lista de arquivos.');
  const entries = new Map();
  for (const entry of manifest) {
    if (!entry || typeof entry.file !== 'string' || entries.has(entry.file)) throw new Error('Manifesto CSV contém arquivo inválido ou duplicado.');
    entries.set(entry.file, entry);
  }
  if (entries.size !== layout.length) throw new Error('Manifesto CSV não corresponde aos dez arquivos obrigatórios.');
  for (const spec of layout) {
    const entry = entries.get(spec.file);
    if (!entry || entry.entity !== spec.entity || entry.delimiter !== spec.delimiter || JSON.stringify(entry.headers) !== JSON.stringify(spec.headers)) throw new Error(`Manifesto e layout divergentes para ${spec.file}. Prepare novamente os CSVs antes da carga.`);
    if (typeof entry.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(entry.sha256)) throw new Error(`SHA256 ausente ou inválido no manifest para ${spec.file}.`);
    const filename = resolve(directory, spec.file);
    if (!existsSync(filename)) throw new Error(`CSV obrigatório ausente: ${spec.file}. Execute npm run etl:download ou configure CSV_DIR.`);
    const input = createReadStream(filename, { encoding: 'utf8' });
    const reader = createInterface({ input, crlfDelay: Infinity });
    let header;
    try { for await (const line of reader) { header = line; break; } } finally { reader.close(); input.destroy(); }
    const actual = parse(header ?? '', { bom: true, delimiter: spec.delimiter, skip_empty_lines: true })[0];
    if (!actual || JSON.stringify(actual) !== JSON.stringify(spec.headers)) throw new Error(`Cabeçalho divergente em ${spec.file}. Atualize o layout e regenere os pipelines antes da carga.`);
    const hash = createHash('sha256');
    const decoder = new TextDecoder('utf-8', { fatal: true });
    try {
      for await (const chunk of createReadStream(filename)) { hash.update(chunk); decoder.decode(chunk, { stream: true }); }
      decoder.decode();
    } catch (error) {
      if (error instanceof TypeError) throw new Error(`Codificação UTF-8 inválida em ${spec.file}. Prepare novamente os CSVs.`);
      throw error;
    }
    if (hash.digest('hex') !== entry.sha256.toLowerCase()) throw new Error(`Hash SHA256 divergente do manifest em ${spec.file}. A carga não foi iniciada.`);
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
    ...Object.fromEntries(Object.entries(environment).filter(([, value]) => value !== undefined)),
    ...mongoEnvironment(environment),
    PROJECT_HOME: root,
    CSV_DIR: resolve(root, environment.CSV_DIR || 'etl/data'),
    PG_SOURCE_SSLMODE: environment.PG_SOURCE_SSLMODE || (environment.PG_SOURCE_SSL === 'true' ? 'verify-full' : 'disable'),
    DW_SSLMODE: environment.DW_SSLMODE || (environment.DW_SSL === 'true' ? 'verify-full' : 'disable'),
    PG_SOURCE_SSL_CA: environment.PG_SOURCE_SSL_CA || '', DW_SSL_CA: environment.DW_SSL_CA || '',
  };
  const count = await preflightCsv(env.CSV_DIR);
  const configDirectory = resolve(root, '.cache/hop-launch');
  if (checkOnly) {
    await prepareMongoTls(env, configDirectory, { checkOnly: true });
    console.log(`Pré-carga verificada: Hop, plugin MongoDB, CA pública quando configurada e ${count} CSVs com manifest, SHA256 e cabeçalhos oficiais.`);
    return 0;
  }
  await mkdir(configDirectory, { recursive: true });
  // This local configuration contains paths only; credentials remain in the child environment.
  await writeFile(join(configDirectory, 'hop-config.json'), JSON.stringify({ projectsConfig: {
    enabled: true, projectMandatory: true, defaultProject: 'ufs',
    projectConfigurations: [{ projectName: 'ufs', projectHome: root, configFilename: 'etl/config/project-config.json' }],
  } }, null, 2));
  const swt = process.platform === 'win32' ? 'win64' : `${process.platform === 'darwin' ? 'osx' : 'linux'}/${process.arch === 'arm64' ? 'arm64' : 'x86_64'}`;
  const classpath = [join(hopHome, 'lib/core/*'), join(hopHome, `lib/swt/${swt}/*`)].join(delimiter);
  const java = jdkExecutable('java', environment);
  const tls = await prepareMongoTls(env, configDirectory);
  const args = [
    '-Xmx1024m', '-Dfile.encoding=UTF-8', '-Dstdout.encoding=UTF-8', '-Dstderr.encoding=UTF-8', ...tls.javaArgs, '-cp', classpath,
    `-DHOP_PLUGIN_BASE_FOLDERS=${join(hopHome, 'plugins')}`,
    `-DHOP_CONFIG_FOLDER=${configDirectory}`, `-DHOP_AUDIT_FOLDER=${join(configDirectory, 'audit')}`,
    '-DHOP_PLATFORM_RUNTIME=Run', '-DHOP_IMPORT_ENVIRONMENT_VARIABLES=Y',
    'org.apache.hop.run.HopRun',
    '--project=ufs', `--file=${file}`, '--runconfig=local', '--level=BASIC',
  ];
  const secrets = [...new Set([env.PG_SOURCE_PASSWORD, env.DW_PASSWORD, env.MONGO_PASSWORD, env.MONGO_URI, env.HOP_MONGO_URI].filter(Boolean))].sort((a, b) => b.length - a.length);
  const sanitize = text => secrets.reduce((result, secret) => result.replaceAll(secret, '[redigido]'), text);
  console.log(`Apache Hop: carga nativa com ${count} CSVs; PostgreSQL, MongoDB e DW configurados.`);
  try { return await new Promise((resolveCode, reject) => {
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
  }); } finally { await tls.cleanup(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  dotenv({ path: resolve(root, '.env'), quiet: true });
  launchHop({ checkOnly: process.argv.includes('--check') }).then(code => { process.exitCode = code; }).catch(error => {
    console.error(error.message); process.exitCode = 1;
  });
}

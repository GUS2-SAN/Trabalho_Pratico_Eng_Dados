import {spawn} from 'node:child_process';
import {mkdir, mkdtemp, readFile, rm, rmdir} from 'node:fs/promises';
import {createServer, isIP} from 'node:net';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {config as loadEnv} from 'dotenv';

const root = fileURLToPath(new URL('../', import.meta.url));

export function tunnelConfig(env = process.env) {
  const configuration = {
    profile: env.AWS_PROFILE || 'ufs',
    region: env.AWS_REGION || 'us-east-1',
    instanceId: env.AWS_MONGO_INSTANCE_ID || '',
    user: env.AWS_SSH_USER || 'ubuntu',
    port: Number(env.MONGO_TUNNEL_PORT || '27017'),
  };
  if (!/^[A-Za-z0-9_][A-Za-z0-9_. -]{0,127}$/.test(configuration.profile)) {
    throw new Error('AWS_PROFILE inválido.');
  }
  if (!/^[a-z]{2}(?:-[a-z]+)+-\d+$/.test(configuration.region)) {
    throw new Error('AWS_REGION inválido.');
  }
  if (!/^i-(?:[a-f0-9]{8}|[a-f0-9]{17})$/.test(configuration.instanceId)) {
    throw new Error('Configure AWS_MONGO_INSTANCE_ID com o ID exato da instância.');
  }
  if (!/^[A-Za-z_][A-Za-z0-9_-]{0,31}$/.test(configuration.user)) {
    throw new Error('AWS_SSH_USER inválido.');
  }
  if (!/^\d+$/.test(env.MONGO_TUNNEL_PORT || '27017') || !Number.isInteger(configuration.port)
      || configuration.port < 1 || configuration.port > 65535) {
    throw new Error('MONGO_TUNNEL_PORT deve ser uma porta entre 1 e 65535.');
  }
  return configuration;
}

function awsOptions(configuration) {
  return ['--profile', configuration.profile, '--region', configuration.region,
    '--output', 'json', '--no-cli-pager', '--cli-connect-timeout', '10', '--cli-read-timeout', '20'];
}

export function describeArgs(configuration) {
  return ['ec2', 'describe-instances', '--instance-ids', configuration.instanceId,
    '--filters', 'Name=instance-state-name,Values=running', ...awsOptions(configuration)];
}

export function instanceTarget(response, configuration) {
  const instances = (Array.isArray(response?.Reservations) ? response.Reservations : [])
    .flatMap(reservation => Array.isArray(reservation?.Instances) ? reservation.Instances : []);
  if (instances.length !== 1 || instances[0]?.InstanceId !== configuration.instanceId) {
    throw new Error('A AWS não retornou exatamente a instância configurada.');
  }
  const instance = instances[0];
  if (instance.State?.Name !== 'running') throw new Error('A instância precisa estar running.');
  if (isIP(instance.PublicIpAddress || '') !== 4) throw new Error('A instância não tem IPv4 público válido.');
  const zone = instance.Placement?.AvailabilityZone;
  if (typeof zone !== 'string' || !new RegExp(`^${configuration.region}[a-z]$`).test(zone)) {
    throw new Error('A zona de disponibilidade não corresponde à região configurada.');
  }
  return {host: instance.PublicIpAddress, zone};
}

export function keygenArgs(privateKeyPath) {
  // O argumento vazio é passado diretamente pelo Node, sem interpretação de shell.
  return ['-q', '-t', 'ed25519', '-N', '', '-C', 'ufs-mongodb-tunnel', '-f', privateKeyPath];
}

export function sendKeyArgs(configuration, target, publicKey) {
  return ['ec2-instance-connect', 'send-ssh-public-key', '--instance-id', configuration.instanceId,
    '--instance-os-user', configuration.user, '--availability-zone', target.zone,
    '--ssh-public-key', publicKey.trim(), ...awsOptions(configuration)];
}

export function sshArgs(configuration, target, privateKeyPath, knownHostsPath) {
  if (/[\r\n"]/.test(knownHostsPath)) throw new Error('Caminho de known_hosts inválido.');
  return ['-F', 'none', '-N', '-L', `127.0.0.1:${configuration.port}:127.0.0.1:27017`,
    '-i', privateKeyPath, '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes',
    '-o', 'ExitOnForwardFailure=yes', '-o', 'ServerAliveInterval=30',
    '-o', 'ConnectTimeout=15', '-o', 'StrictHostKeyChecking=accept-new',
    '-o', `HostKeyAlias=${configuration.instanceId}`,
    '-o', `UserKnownHostsFile="${knownHostsPath.replaceAll('\\', '/')}"`,
    `${configuration.user}@${target.host}`];
}

export function checkLocalPort(port) {
  return new Promise((available, reject) => {
    const server = createServer();
    server.once('error', error => reject(new Error(error.code === 'EADDRINUSE'
      ? `A porta local 127.0.0.1:${port} já está em uso. Encerre o serviço conflitante antes de iniciar o túnel.`
      : `Não foi possível reservar a porta local 127.0.0.1:${port}.`)));
    server.listen({host: '127.0.0.1', port, exclusive: true}, () => server.close(available));
  });
}

function command(binary, args, signal, foreground = false) {
  return new Promise((resolveCommand, reject) => {
    const child = spawn(binary, args, {
      shell: false, windowsHide: true, signal,
      timeout: foreground ? 0 : 35000,
      stdio: foreground ? 'inherit' : ['ignore', 'pipe', 'ignore'],
      env: {...process.env, AWS_PAGER: '', AWS_CLI_AUTO_PROMPT: 'off'},
    });
    let output = '';
    let excessiveOutput = false;
    let executionError;
    child.stdout?.on('data', chunk => {
      if (output.length + chunk.length > 1024 * 1024) {
        excessiveOutput = true;
        child.kill();
      } else output += chunk.toString('utf8');
    });
    child.once('error', error => { executionError = error; });
    child.once('close', code => {
      // Aguarda o processo encerrar antes de limpar sua chave, inclusive após Ctrl+C.
      if (executionError) {
        reject(new Error(executionError.code === 'ENOENT'
          ? 'Instale AWS CLI e OpenSSH e confira o PATH.'
          : 'Não foi possível executar AWS CLI ou OpenSSH.'));
      } else if (code !== 0 || excessiveOutput) {
        reject(new Error('AWS CLI ou OpenSSH falhou. Confira o perfil, a sessão AWS e o acesso SSH.'));
      } else resolveCommand(output);
    });
  });
}

function nativeSsh(name) {
  return process.platform === 'win32'
    ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'OpenSSH', `${name}.exe`)
    : name;
}

export async function launchTunnel(configuration = tunnelConfig()) {
  const controller = new AbortController();
  let interrupted = false;
  let temporaryDirectory;
  const stop = () => { interrupted = true; controller.abort(); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    await checkLocalPort(configuration.port);
    const target = instanceTarget(JSON.parse(await command('aws', describeArgs(configuration), controller.signal)), configuration);
    const cache = resolve(root, '.cache/aws-tunnel');
    const knownHostsPath = resolve(root, '.cache/aws-integration/known_hosts');
    await mkdir(cache, {recursive: true, mode: 0o700});
    await mkdir(resolve(root, '.cache/aws-integration'), {recursive: true, mode: 0o700});
    temporaryDirectory = await mkdtemp(join(cache, 'key-'));
    const privateKeyPath = join(temporaryDirectory, 'id_ed25519');
    await command(nativeSsh('ssh-keygen'), keygenArgs(privateKeyPath), controller.signal);
    const publicKey = await readFile(`${privateKeyPath}.pub`, 'utf8');
    const pushed = JSON.parse(await command('aws', sendKeyArgs(configuration, target, publicKey), controller.signal));
    if (pushed.Success !== true) throw new Error('O EC2 Instance Connect não aceitou a chave pública temporária.');
    console.log(`Iniciando túnel MongoDB em 127.0.0.1:${configuration.port}. Use Ctrl+C para encerrar.`);
    await command(nativeSsh('ssh'), sshArgs(configuration, target, privateKeyPath, knownHostsPath), controller.signal, true);
    return 0;
  } catch (error) {
    if (interrupted) return 0;
    if (error instanceof SyntaxError) throw new Error('AWS CLI retornou uma resposta JSON inválida.');
    throw error;
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    if (temporaryDirectory) {
      // Remove somente os dois arquivos gerados nesta execução; preserva os pins de host.
      await rm(join(temporaryDirectory, 'id_ed25519'), {force: true});
      await rm(join(temporaryDirectory, 'id_ed25519.pub'), {force: true});
      await rmdir(temporaryDirectory);
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  loadEnv({path: resolve(root, '.env'), quiet: true});
  launchTunnel().then(code => { process.exitCode = code; }).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

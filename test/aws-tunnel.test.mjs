import assert from 'node:assert/strict';
import test from 'node:test';
import {createServer} from 'node:net';
import {checkLocalPort, describeArgs, instanceTarget, keygenArgs, sendKeyArgs, sshArgs, tunnelConfig} from '../scripts/aws-tunnel.mjs';

const id = 'i-0123456789abcdef0';
const configuration = tunnelConfig({AWS_MONGO_INSTANCE_ID: id});
function response(overrides = {}) {
  return {Reservations: [{Instances: [{InstanceId: id, State: {Name: 'running'},
    PublicIpAddress: '203.0.113.4', Placement: {AvailabilityZone: 'us-east-1a'}, ...overrides}]}]};
}

test('configuração usa somente opções AWS/SSH e defaults locais', () => {
  assert.deepEqual(configuration, {profile: 'ufs', region: 'us-east-1', instanceId: id, user: 'ubuntu', port: 27017});
  assert.deepEqual(tunnelConfig({AWS_MONGO_INSTANCE_ID: id, MONGO_URI: 'secret', AWS_SECRET_ACCESS_KEY: 'secret'}), configuration);
  assert.deepEqual(tunnelConfig({AWS_MONGO_INSTANCE_ID: id, AWS_PROFILE: 'estudos', AWS_REGION: 'sa-east-1',
    AWS_SSH_USER: 'ec2-user', MONGO_TUNNEL_PORT: '37018'}),
  {profile: 'estudos', region: 'sa-east-1', instanceId: id, user: 'ec2-user', port: 37018});
});

test('configuração rejeita IDs, portas e opções inválidas antes de executar comandos', () => {
  for (const env of [{}, {AWS_MONGO_INSTANCE_ID: 'i-123; command'}, {AWS_MONGO_INSTANCE_ID: 'i-123'},
    ...['0', '65536', '3.5', '1e3', '-1', ' 37017', '37017\n'].map(MONGO_TUNNEL_PORT => ({AWS_MONGO_INSTANCE_ID: id, MONGO_TUNNEL_PORT})),
    {AWS_MONGO_INSTANCE_ID: id, AWS_PROFILE: '--other'}, {AWS_MONGO_INSTANCE_ID: id, AWS_PROFILE: 'ufs\nother'},
    {AWS_MONGO_INSTANCE_ID: id, AWS_REGION: 'us-east-1;'}, {AWS_MONGO_INSTANCE_ID: id, AWS_SSH_USER: 'ubuntu@other'}]) {
    assert.throws(() => tunnelConfig(env));
  }
});

test('consulta AWS usa ID exato, filtro running e perfil explícito', () => {
  const args = describeArgs(configuration);
  assert.deepEqual(args.slice(0, 6), ['ec2', 'describe-instances', '--instance-ids', id,
    '--filters', 'Name=instance-state-name,Values=running']);
  assert.equal(args[args.indexOf('--profile') + 1], 'ufs');
  assert.equal(args[args.indexOf('--region') + 1], 'us-east-1');
  assert.ok(args.includes('--no-cli-pager'));
});

test('alvo exige exatamente a instância running com IPv4 e AZ da região', () => {
  assert.deepEqual(instanceTarget(response(), configuration), {host: '203.0.113.4', zone: 'us-east-1a'});
  for (const bad of [null, {}, {Reservations: []}, response({InstanceId: 'i-aaaaaaaaaaaaaaaaa'}),
    response({State: {Name: 'stopped'}}), response({PublicIpAddress: undefined}), response({PublicIpAddress: 'bad'}),
    response({PublicIpAddress: '::1'}), response({Placement: {AvailabilityZone: 'sa-east-1a'}}),
    response({Placement: {AvailabilityZone: 'us-east-1a\n'}}),
    {Reservations: [...response().Reservations, ...response().Reservations]}]) {
    assert.throws(() => instanceTarget(bad, configuration));
  }
});

test('ssh-keygen mantém passphrase vazia como argumento separado e chave temporária', () => {
  const path = 'C:\\workspace com espaço\\.cache\\aws-tunnel\\key-123\\id_ed25519';
  assert.deepEqual(keygenArgs(path), ['-q', '-t', 'ed25519', '-N', '', '-C', 'ufs-mongodb-tunnel', '-f', path]);
});

test('Instance Connect envia somente chave pública para ID/usuário/AZ configurados', () => {
  const args = sendKeyArgs(configuration, instanceTarget(response(), configuration), 'ssh-ed25519 AAAATEST public\n');
  assert.deepEqual(args.slice(0, 10), ['ec2-instance-connect', 'send-ssh-public-key', '--instance-id', id,
    '--instance-os-user', 'ubuntu', '--availability-zone', 'us-east-1a', '--ssh-public-key', 'ssh-ed25519 AAAATEST public']);
  assert.ok(!args.some(value => value.includes('PRIVATE KEY')));
});

test('SSH encaminha só loopback e mantém pin, identidade exclusiva e verificação de host', () => {
  const key = 'C:\\workspace com espaço\\.cache\\aws-tunnel\\key-123\\id_ed25519';
  const hosts = 'C:\\workspace com espaço\\.cache\\aws-integration\\known_hosts';
  const args = sshArgs(configuration, instanceTarget(response(), configuration), key, hosts);
  assert.equal(args[args.indexOf('-L') + 1], '127.0.0.1:27017:127.0.0.1:27017');
  assert.equal(args[args.indexOf('-i') + 1], key);
  assert.equal(args.at(-1), 'ubuntu@203.0.113.4');
  for (const option of ['ExitOnForwardFailure=yes', 'ServerAliveInterval=30', 'BatchMode=yes', 'IdentitiesOnly=yes',
    'StrictHostKeyChecking=accept-new', `HostKeyAlias=${id}`,
    'UserKnownHostsFile="C:/workspace com espaço/.cache/aws-integration/known_hosts"']) assert.ok(args.includes(option));
  assert.deepEqual(args.slice(0, 3), ['-F', 'none', '-N']);
  assert.ok(!args.includes('-g') && !args.includes('-R') && !args.some(value => value.includes('0.0.0.0')));
  assert.throws(() => sshArgs(configuration, {host: '203.0.113.4'}, key, 'hosts\nother'));
});

test('porta ocupada falha claramente antes da AWS e porta livre é liberada após a verificação', async () => {
  const server = createServer();
  await new Promise(resolve => server.listen({host: '127.0.0.1', port: 0, exclusive: true}, resolve));
  const port = server.address().port;
  try {
    await assert.rejects(checkLocalPort(port), /já está em uso/);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
  await checkLocalPort(port);
  await checkLocalPort(port);
});

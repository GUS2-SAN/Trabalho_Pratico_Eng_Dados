import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../src/app.js';

test('HTTP recusa URL malformada, charset/encoding não suportados e corpo excessivo sem responder 500',async () => {
  const server = createApp().listen(0,'127.0.0.1');
  await once(server,'listening');
  const port = (server.address() as { port: number }).port;
  const base = `http://127.0.0.1:${port}/api/nosql`;
  const cases: [string, RequestInit, number, string][] = [
    ['/estudantes/%',{},400,'INVALID_URL'],
    ['/usuarios',{ method: 'POST', headers: { 'Content-Type': 'application/json; charset=iso-8859-1' }, body: '{}' },415,'UNSUPPORTED_MEDIA_TYPE'],
    ['/usuarios',{ method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'unknown' }, body: '{}' },415,'UNSUPPORTED_MEDIA_TYPE'],
    ['/usuarios',{ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nome: 'x'.repeat(270000) }) },413,'PAYLOAD_TOO_LARGE'],
  ];
  try {
    for (const [path,options,status,code] of cases) {
      const response = await fetch(`${base}${path}`,options);
      assert.equal(response.status,status);
      const body = await response.json();
      assert.equal(body.error.code,code);
      assert.equal(Object.hasOwn(body.error,'stack'),false);
      assert.equal(JSON.stringify(body).includes('node_modules'),false);
    }
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
});

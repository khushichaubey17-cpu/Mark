import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { sellbird, sellbirdConfig } from './sellbird.js';

function fakeSellbird(handler) {
  return new Promise((resolve) => {
    const seen = [];
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        seen.push({ method: req.method, url: req.url, headers: req.headers, body: body ? JSON.parse(body) : null });
        const [status, payload] = handler(req, body);
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(typeof payload === 'string' ? payload : JSON.stringify(payload));
      });
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, seen, port: server.address().port }));
  });
}

test('config: loopback URL is its own Host; a service name needs the loopback Host', () => {
  assert.equal(sellbirdConfig({ SELLBIRD_URL: 'http://127.0.0.1:5565' }).hostHeader, '127.0.0.1:5565');
  assert.equal(sellbirdConfig({ SELLBIRD_URL: 'http://sellbird:5556' }).hostHeader, '127.0.0.1:5555');
  assert.equal(sellbirdConfig({ SELLBIRD_URL: 'http://sellbird:5556', SELLBIRD_HOST_HEADER: 'localhost:5555' }).hostHeader, 'localhost:5555');
});

test('sends the bearer token, a loopback Host and JSON', async () => {
  const { server, seen, port } = await fakeSellbird(() => [200, { ok: true, imported: 1 }]);
  const env = { SELLBIRD_URL: `http://127.0.0.1:${port}`, SELLBIRD_TOKEN: 'tok' };
  try {
    const result = await sellbird.post('/api/leados/import', { companies: [{ ref: 'a' }] }, { env });
    assert.deepEqual(result, { ok: true, imported: 1 });
    assert.equal(seen[0].headers.authorization, 'Bearer tok');
    assert.equal(seen[0].headers.host, `127.0.0.1:${port}`);
    assert.equal(seen[0].headers['content-type'], 'application/json');
    assert.deepEqual(seen[0].body, { companies: [{ ref: 'a' }] });
  } finally {
    server.close();
  }
});

test('refusals and outages become readable errors', async () => {
  const { server, port } = await fakeSellbird((req) => (
    req.url === '/denied' ? [401, { error: 'unauthorized' }]
      : req.url === '/busy' ? [409, { ok: false, error: 'a discovery run is already going' }]
        : [200, 'not json']));
  const env = { SELLBIRD_URL: `http://127.0.0.1:${port}`, SELLBIRD_TOKEN: 'tok' };
  try {
    await assert.rejects(sellbird.get('/denied', { env }), (e) => e.status === 502 && /refused the token/.test(e.message));
    await assert.rejects(sellbird.get('/busy', { env }), (e) => e.status === 409 && /already going/.test(e.message));
    await assert.rejects(sellbird.get('/html', { env }), (e) => e.status === 502 && /not JSON/.test(e.message));
  } finally {
    server.close();
  }
  await assert.rejects(sellbird.get('/x', { env }), (e) => e.status === 503 && /not reachable/.test(e.message));
  await assert.rejects(sellbird.get('/x', { env: {} }), (e) => e.status === 503 && /SELLBIRD_TOKEN/.test(e.message));
});

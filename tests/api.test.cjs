const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { POST } = require('../.test-build/app/api/game/route');
const token = () => randomBytes(32).toString('hex');
const request = (event, payload, session, extra = {}) => new Request('http://localhost:3000/api/game', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: 'Bearer ' + session } : {}), ...extra },
  body: JSON.stringify({ event, payload, requestId: randomUUID() }),
});
test('same-origin API supports create/join/start with one application', async () => {
  const host = token(), guest = token();
  for (const session of [host, guest]) assert.equal((await POST(request('connect', null, session))).status, 200);
  const created = await POST(request('create-lobby', 'API Host', host));
  assert.equal(created.headers.get('cache-control'), 'no-store');
  const room = await created.json();
  assert.equal(room.ok, true);
  const code = room.lobby.code;
  assert.equal((await (await POST(request('join-lobby', { code, name: 'API Guest' }, guest))).json()).ok, true);
  const started = await (await POST(request('start-game', { code }, host))).json();
  assert.equal(started.ok, true);
  assert.equal(Object.values(started.game.balances).length, 2);
});
test('API rejects missing authentication and cross-site requests', async () => {
  assert.equal((await POST(request('connect', null))).status, 401);
  assert.equal((await POST(request('connect', null, token(), { Origin: 'https://unrelated.example' }))).status, 403);
});
test('API rejects malformed JSON and oversized requests', async () => {
  for (const body of ['{', 'null', JSON.stringify({ event: 'connect', payload: 'x'.repeat(20000) })]) {
    const response = await POST(new Request('http://localhost:3000/api/game', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }));
    assert.ok([400, 413].includes(response.status));
  }
});
test('Vercel never silently falls back to process memory when storage is missing', async () => {
  const keys = ['VERCEL', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN'];
  const original = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  try {
    for (const key of keys) delete process.env[key];
    process.env.VERCEL = '1';
    const response = await POST(request('connect', null, token()));
    assert.equal(response.status, 503);
    assert.equal((await response.json()).reason, 'STORE_NOT_CONFIGURED');
  } finally {
    for (const key of keys) if (original[key] === undefined) delete process.env[key]; else process.env[key] = original[key];
  }
});

test('same-origin checks work behind the Next.js bind address and Vercel proxy', async () => {
  const response = await POST(new Request('http://0.0.0.0:3000/api/game', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token(), Origin: 'http://localhost:3000', Host: 'localhost:3000', 'x-forwarded-host': 'localhost:3000', 'x-forwarded-proto': 'http' },
    body: JSON.stringify({ event: 'connect', requestId: randomUUID() }),
  }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).ok, true);
});

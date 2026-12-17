const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const base = new URL(process.argv[2] || 'http://localhost:3000');
if (!['http:', 'https:'].includes(base.protocol)) throw new Error('HTTP(S) URL required');
const users = [];
async function command(user, event, payload, requestId = randomUUID(), expectSuccess = true) {
  const response = await fetch(new URL('/api/game', base), {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + user.token, Origin: base.origin },
    body: JSON.stringify({ event, payload, requestId }), signal: AbortSignal.timeout(15000),
  });
  assert.equal(response.status, 200, 'API HTTP ' + response.status);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const reply = await response.json();
  assert.equal(reply.ok, expectSuccess, reply.error || event);
  if (reply.playerId) user.id = reply.playerId;
  if (reply.lobby) user.code = reply.lobby.code;
  return reply;
}
async function user() {
  const value = { token: randomBytes(32).toString('hex') };
  users.push(value);
  await command(value, 'connect');
  return value;
}
(async () => {
  const page = await fetch(base, { signal: AbortSignal.timeout(15000) });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /JOIN GAME/);
  const host = await user(), guest = await user(), outsider = await user();
  await command(host, 'create-lobby', 'Smoke Host');
  const code = host.code;
  assert.match(code, /^[A-Z0-9]{6}$/);
  await command(guest, 'join-lobby', { code: code.toLowerCase(), name: 'Smoke Guest' });
  const started = await command(host, 'start-game', { code });
  assert.equal(started.game.balances[host.id], 1500);
  await Promise.all(Array.from({ length: 5 }, () => command(host, 'bank-action', { code, playerId: host.id, amount: 10, action: 'add' })));
  assert.equal((await command(guest, 'poll')).game.balances[host.id], 1550);
  await command(host, 'transfer-money', { code, from: host.id, to: guest.id, amount: 50 });
  const requestId = randomUUID(), deposit = { code, playerId: host.id, amount: 100, action: 'add' };
  await command(host, 'bank-action', deposit, requestId);
  await command(host, 'bank-action', deposit, requestId);
  const sync = await command(guest, 'poll');
  assert.equal(sync.game.balances[host.id], 1600);
  assert.equal(sync.game.balances[guest.id], 1550);
  assert.equal(sync.game.history.length, 7);
  const restored = await command(host, 'connect');
  assert.equal(restored.lobby.hostId, host.id);
  assert.equal(restored.game.balances[host.id], 1600);
  assert.equal((await command(host, 'end-turn', { code })).game.currentTurn, guest.id);
  const denied = await command(outsider, 'get-game-state', { code }, randomUUID(), false);
  assert.equal(denied.reason, 'NOT_MEMBER');
  assert.equal(denied.game, null);
  console.log('PASS: page, lobby, join, start, concurrent updates, transfer, retry, restore, turn and permissions');
})().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(async () => {
  for (const value of users) if (value.code) {
    try { await command(value, 'leave-lobby', { code: value.code }); } catch { /* Preserve the original failure. */ }
  }
});

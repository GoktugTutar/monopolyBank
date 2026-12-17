const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { execute, emptyState, PRESENCE_TIMEOUT, DISCONNECT_GRACE } = require('../.test-build/lib/server/game');
const { MemoryStore, RedisStore, runGame } = require('../.test-build/lib/server/store');
const key = () => randomBytes(32).toString('hex');
let clock = 1000000;
async function client(store, token = key()) {
  const user = { token, id: '', code: '', store, last: null };
  user.request = async (event, payload, requestId = randomUUID(), at = clock) => {
    const result = await runGame(store, event, payload, token, requestId, at);
    user.last = result;
    if (result.playerId) user.id = result.playerId;
    if (result.lobby) user.code = result.lobby.code;
    return result;
  };
  assert.equal((await user.request('connect')).ok, true);
  return user;
}
async function ok(user, event, payload, requestId, at) {
  const result = await user.request(event, payload, requestId, at);
  assert.equal(result.ok, true, result.error);
  return result;
}
async function no(user, event, payload, requestId, at) {
  const result = await user.request(event, payload, requestId, at);
  assert.equal(result.ok, false);
  return result;
}
async function fixture(start = true) {
  const store = new MemoryStore();
  const host = await client(store), guest = await client(store);
  await ok(host, 'create-lobby', 'Host');
  const code = host.code;
  await ok(guest, 'join-lobby', { code, name: 'Guest' });
  if (start) await ok(host, 'start-game', { code });
  return { store, host, guest, code };
}
const poll = user => ok(user, 'poll');

test('create generates a unique six-character lobby and trims names', async () => {
  const store = new MemoryStore(), host = await client(store);
  const result = await ok(host, 'create-lobby', '  Host  ');
  assert.match(host.code, /^[A-Z0-9]{6}$/);
  assert.equal(result.lobby.players[0].name, 'Host');
  assert.equal(result.lobby.hostId, host.id);
  const another = await client(store);
  await ok(another, 'create-lobby', 'Another');
  assert.notEqual(another.code, host.code);
});
test('blank names and malformed payloads are rejected without damaging state', async () => {
  const host = await client(new MemoryStore());
  await no(host, 'create-lobby', '   ');
  await no(host, 'join-lobby', null);
  await no(host, 'bank-action', []);
  await ok(host, 'create-lobby', 'Host');
});
test('codes accept lowercase and whitespace; create/join are idempotent', async () => {
  const { host, guest, code } = await fixture(false);
  await ok(host, 'create-lobby', 'Another');
  assert.equal(host.code, code);
  const result = await ok(guest, 'join-lobby', { code: ' ' + code.toLowerCase() + ' ', name: 'Guest again' });
  assert.equal(result.lobby.players.length, 2);
  assert.equal(new Set(result.lobby.gameSettings.turnOrder).size, 2);
});
test('unknown lobbies report an explicit error', async () => {
  const user = await client(new MemoryStore());
  const result = await no(user, 'get-lobby-state', { code: 'ZZZZZZ' });
  assert.equal(result.reason, 'NOT_FOUND');
});
test('outsiders cannot read room state or change money/turns', async () => {
  const { host, guest, code, store } = await fixture();
  const outsider = await client(store);
  for (const [event, payload] of [
    ['get-lobby-state', { code }], ['get-game-state', { code }],
    ['transfer-money', { code, from: host.id, to: guest.id, amount: 100 }],
    ['bank-action', { code, playerId: host.id, amount: 100, action: 'add' }], ['end-turn', { code }],
  ]) {
    const result = await no(outsider, event, payload);
    assert.equal(result.reason, 'NOT_MEMBER');
    assert.equal(result.lobby, null);
    assert.equal(result.game, null);
  }
});
test('only host changes settings and starts; settings are validated', async () => {
  const { host, guest, code } = await fixture(false);
  await no(guest, 'update-game-settings', { code, gameSettings: { initialBalance: 999 } });
  await no(guest, 'start-game', { code });
  for (const settings of [{ initialBalance: -1 }, { turnOrder: [host.id, host.id] }, { firstPlayer: 'missing' }, { quickButtons: [10, -1, 20] }]) {
    await no(host, 'update-game-settings', { code, gameSettings: settings });
  }
  await ok(host, 'update-game-settings', { code, gameSettings: { initialBalance: 2000, firstPlayer: guest.id, turnOrder: [guest.id, host.id], quickButtons: [25, 75, 150] } });
  const result = await ok(host, 'start-game', { code });
  assert.equal(result.game.balances[host.id], 2000);
  assert.equal(result.game.currentTurn, guest.id);
});
test('start needs two connected players and cannot reset an existing game', async () => {
  const store = new MemoryStore(), host = await client(store);
  await ok(host, 'create-lobby', 'Host');
  await no(host, 'start-game', { code: host.code });
  const guest = await client(store);
  await ok(guest, 'join-lobby', { code: host.code, name: 'Guest' });
  await ok(host, 'start-game', { code: host.code });
  await no(host, 'start-game', { code: host.code });
  await no(host, 'update-game-settings', { code: host.code, gameSettings: { initialBalance: 0 } });
});
test('new players cannot join started games', async () => {
  const { store, code } = await fixture();
  const late = await client(store);
  await no(late, 'join-lobby', { code, name: 'Late' });
});
test('transfers, bank operations and history appear for all players', async () => {
  const { host, guest, code } = await fixture();
  await ok(host, 'transfer-money', { code, from: host.id, to: guest.id, amount: 100 });
  await ok(host, 'bank-action', { code, playerId: host.id, amount: 200, action: 'add' });
  await ok(host, 'bank-action', { code, playerId: host.id, amount: 50, action: 'remove' });
  const result = await poll(guest);
  assert.equal(result.game.balances[host.id], 1550);
  assert.equal(result.game.balances[guest.id], 1600);
  assert.equal(result.game.history.length, 3);
  assert.equal(new Set(result.game.history.map(item => item.id)).size, 3);
});
test('negative, fractional, zero, nonnumeric and excessive amounts rejected', async () => {
  const { host, guest, code } = await fixture();
  for (const amount of [-10, 0, 1.5, '100', null, 1e20, 2000]) {
    await no(host, 'transfer-money', { code, from: host.id, to: guest.id, amount });
  }
  await no(host, 'transfer-money', { code, from: host.id, to: 'missing', amount: 10 });
  await no(host, 'transfer-money', { code, from: host.id, to: host.id, amount: 10 });
  await no(host, 'bank-action', { code, playerId: host.id, amount: 2000, action: 'remove' });
  await no(host, 'bank-action', { code, playerId: host.id, amount: 10, action: 'invalid' });
  const result = await poll(host);
  assert.equal(result.game.balances[host.id], 1500);
  assert.equal(result.game.history.length, 0);
});
test('members cannot impersonate others or act out of turn', async () => {
  const { host, guest, code } = await fixture();
  await no(guest, 'transfer-money', { code, from: host.id, to: guest.id, amount: 10 });
  await no(guest, 'bank-action', { code, playerId: host.id, amount: 10, action: 'add' });
  await no(guest, 'transfer-money', { code, from: guest.id, to: host.id, amount: 10 });
  await no(guest, 'end-turn', { code });
});
test('turns cycle through players', async () => {
  const { host, guest, code } = await fixture();
  assert.equal((await ok(host, 'end-turn', { code })).game.currentTurn, guest.id);
  assert.equal((await ok(guest, 'end-turn', { code })).game.currentTurn, host.id);
});
test('only host can undo selected and latest operations', async () => {
  const { host, guest, code } = await fixture();
  const transfer = await ok(host, 'transfer-money', { code, from: host.id, to: guest.id, amount: 100 });
  const transactionId = transfer.game.history[0].id;
  await ok(host, 'bank-action', { code, playerId: host.id, amount: 50, action: 'add' });
  await no(guest, 'undo-transaction', { code });
  await no(guest, 'undo-specific-transaction', { code, transactionId });
  const result = await ok(host, 'undo-specific-transaction', { code, transactionId });
  assert.equal(result.game.balances[host.id], 1550);
  assert.equal((await ok(host, 'undo-transaction', { code })).game.balances[host.id], 1500);
  await no(host, 'undo-transaction', { code });
});
test('undo does not create negative balances', async () => {
  const { host, guest, code } = await fixture();
  const deposit = await ok(host, 'bank-action', { code, playerId: host.id, amount: 2000, action: 'add' });
  await ok(host, 'transfer-money', { code, from: host.id, to: guest.id, amount: 3000 });
  await no(host, 'undo-specific-transaction', { code, transactionId: deposit.game.history[0].id });
  assert.equal((await poll(host)).game.balances[host.id], 500);
});
test('retrying a request after a lost response applies money only once', async () => {
  const { host, code } = await fixture();
  const requestId = randomUUID(), payload = { code, playerId: host.id, amount: 100, action: 'add' };
  await ok(host, 'bank-action', payload, requestId);
  const result = await ok(host, 'bank-action', payload, requestId);
  assert.equal(result.game.balances[host.id], 1600);
  assert.equal(result.game.history.length, 1);
  await no(host, 'bank-action', { ...payload, amount: 200 }, requestId);
});
test('concurrent requests cannot overwrite each other', async () => {
  const { host, code } = await fixture();
  await Promise.all(Array.from({ length: 5 }, () => ok(host, 'bank-action', { code, playerId: host.id, amount: 10, action: 'add' })));
  const result = await poll(host);
  assert.equal(result.game.balances[host.id], 1550);
  assert.equal(result.game.history.length, 5);
});
test('concurrent retry of the same transaction still applies it once', async () => {
  const { host, code } = await fixture(), requestId = randomUUID();
  await Promise.all(Array.from({ length: 5 }, () => ok(host, 'bank-action', { code, playerId: host.id, amount: 100, action: 'add' }, requestId)));
  assert.equal((await poll(host)).game.balances[host.id], 1600);
});
test('a new request handler instance restores identity, room, balance and history', async () => {
  const { host, code, store } = await fixture();
  await ok(host, 'bank-action', { code, playerId: host.id, amount: 100, action: 'add' });
  const restored = await client(store, host.token);
  const result = await poll(restored);
  assert.equal(restored.id, host.id);
  assert.equal(result.lobby.hostId, host.id);
  assert.equal(result.lobby.players.length, 2);
  assert.equal(result.game.balances[host.id], 1600);
  assert.equal(result.game.history.length, 1);
});
test('unknown tokens cannot access an existing player identity', async () => {
  const { host, code, store } = await fixture();
  const stranger = await client(store);
  assert.notEqual(stranger.id, host.id);
  await no(stranger, 'get-lobby-state', { code });
  await assert.rejects(() => runGame(store, 'poll', null, host.id), /Oturum/);
});
test('lost presence transfers host and turn after grace; returning player keeps money', async () => {
  const { host, guest, code } = await fixture();
  await ok(host, 'bank-action', { code, playerId: host.id, amount: 100, action: 'add' });
  const absentAt = clock + PRESENCE_TIMEOUT + DISCONNECT_GRACE + 1;
  // The guest stays present while the host disappears.
  await ok(guest, 'poll', null, undefined, clock + 20000);
  const result = await ok(guest, 'poll', null, undefined, absentAt);
  assert.equal(result.lobby.hostId, guest.id);
  assert.equal(result.game.currentTurn, guest.id);
  assert.equal(result.lobby.players.find(player => player.id === host.id).connected, false);
  const restored = await ok(host, 'connect', null, undefined, absentAt + 1);
  assert.equal(restored.game.balances[host.id], 1600);
  assert.equal(restored.lobby.hostId, guest.id);
  assert.equal(restored.lobby.players.find(player => player.id === host.id).connected, true);
});
test('brief refresh retains the host role and turn', async () => {
  const { host, guest } = await fixture();
  await ok(guest, 'poll', null, undefined, clock + PRESENCE_TIMEOUT + 1);
  const restored = await ok(host, 'connect', null, undefined, clock + PRESENCE_TIMEOUT + 2);
  assert.equal(restored.lobby.hostId, host.id);
  assert.equal(restored.game.currentTurn, host.id);
});
test('kick removes membership and tells the removed player on their next poll', async () => {
  const { host, guest, code } = await fixture(false);
  await no(guest, 'kick-player', { code, playerId: host.id });
  await no(host, 'kick-player', { code, playerId: host.id });
  await ok(host, 'kick-player', { code, playerId: guest.id });
  const result = await poll(guest);
  assert.equal(result.lobby, null);
  assert.equal(result.game, null);
  assert.equal(result.notice.code, code);
  await no(guest, 'get-lobby-state', { code });
});
test('leaving lets the same tab create a new game; historical names remain', async () => {
  const { host, guest, code } = await fixture();
  await ok(host, 'leave-lobby', { code });
  const result = await poll(guest);
  assert.equal(result.lobby.hostId, guest.id);
  assert.equal(result.game.currentTurn, guest.id);
  assert.equal(result.lobby.players.find(player => player.id === host.id).name, 'Host');
  await no(host, 'join-lobby', { code, name: 'Host' });
  await ok(host, 'create-lobby', 'New game');
  assert.notEqual(host.code, code);
});
test('leaving a waiting lobby repairs first player and turn order', async () => {
  const { host, guest, code } = await fixture(false);
  await ok(host, 'leave-lobby', { code });
  const result = await poll(guest);
  assert.equal(result.lobby.gameSettings.firstPlayer, guest.id);
  assert.deepEqual(result.lobby.gameSettings.turnOrder, [guest.id]);
});
test('waiting lobbies enforce the player limit', async () => {
  const { host, code, store } = await fixture(false);
  for (let count = 0; count < 6; count++) { const user = await client(store); await ok(user, 'join-lobby', { code, name: 'Player ' + count }); }
  const extra = await client(store);
  await no(extra, 'join-lobby', { code, name: 'Ninth' });
  assert.equal((await poll(host)).lobby.players.length, 8);
});
test('responses never expose session tokens or other rooms', async () => {
  const { host, guest, store } = await fixture();
  const user = await client(store);
  await ok(user, 'create-lobby', 'Private room');
  const serialized = JSON.stringify(await poll(host));
  for (const forbidden of [host.token, guest.token, user.token, user.code]) assert.equal(serialized.includes(forbidden), false);
});
test('inactive rooms and sessions expire instead of growing indefinitely', async () => {
  const { host, code, store } = await fixture(false);
  const result = await ok(host, 'connect', null, undefined, clock + 86400001);
  assert.equal(result.lobby, null);
  assert.equal(JSON.parse(await store.read()).rooms[code], undefined);
});
test('state can be read through independent Redis clients', { skip: !process.env.TEST_REDIS_URL || !process.env.TEST_REDIS_TOKEN }, async () => {
  const name = 'monopoly:test:' + randomUUID();
  const first = new RedisStore(process.env.TEST_REDIS_URL, process.env.TEST_REDIS_TOKEN, name);
  const second = new RedisStore(process.env.TEST_REDIS_URL, process.env.TEST_REDIS_TOKEN, name);
  const host = await client(first), guest = await client(second);
  await ok(host, 'create-lobby', 'Redis Host');
  await ok(guest, 'join-lobby', { code: host.code, name: 'Redis Guest' });
  await ok(host, 'start-game', { code: host.code });
  await Promise.all(Array.from({ length: 3 }, (_, index) => runGame(index % 2 ? first : second, 'bank-action', { code: host.code, playerId: host.id, amount: 10, action: 'add' }, host.token, randomUUID(), clock)));
  const result = await poll(guest);
  assert.equal(result.game.balances[host.id], 1530);
  assert.equal(result.game.history.length, 3);
});

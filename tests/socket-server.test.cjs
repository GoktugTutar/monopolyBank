const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { io } = require('socket.io-client');

let server, url;
const clients = new Set();
before(async () => {
  server = spawn(process.execPath, ['dist/socket-server.js'], {
    env: { ...process.env, PORT: '0', DISCONNECT_GRACE_MS: '200' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  url = await new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error('Server startup timeout: ' + output)), 5000);
    server.stdout.on('data', chunk => {
      output += chunk;
      const match = output.match(/listening on port (\d+)/);
      if (match) { clearTimeout(timer); resolve('http://localhost:' + match[1]); }
    });
    server.stderr.on('data', chunk => { output += chunk; });
    server.once('error', reject);
    server.once('exit', code => { clearTimeout(timer); reject(new Error('Server exited: ' + code + ' ' + output)); });
  });
});
after(async () => {
  for (const client of clients) client.socket.disconnect();
  if (server && server.exitCode === null) { const exited = once(server, 'exit'); server.kill(); await exited; }
});
async function connect(token) {
  const socket = io(url, { autoConnect: false, reconnection: false, auth: { sessionToken: token } });
  const client = { socket, lobby: null, game: null, history: [], updates: 0 };
  socket.on('lobby-updated', lobby => { client.lobby = lobby; });
  socket.on('game-updated', game => { client.game = game; client.updates++; });
  socket.on('transaction-history', history => { client.history = history; });
  const session = new Promise((resolve, reject) => {
    socket.once('session', resolve);
    socket.once('connect_error', reject);
  });
  socket.connect();
  client.session = await session;
  clients.add(client);
  return client;
}
function request(client, event, payload) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Request timeout: ' + event)), 2000);
    client.socket.emit(event, payload, result => { clearTimeout(timer); resolve(result); });
  });
}
async function ok(client, event, payload) { const result = await request(client, event, payload); assert.equal(result.ok, true, result.error); }
async function rejected(client, event, payload) { const result = await request(client, event, payload); assert.equal(result.ok, false); }
const id = client => client.session.playerId;
async function fixture(start = true) {
  const host = await connect(), guest = await connect();
  await ok(host, 'create-lobby', 'Host');
  const code = host.lobby.code;
  await ok(guest, 'join-lobby', { code, name: 'Guest' });
  await ok(host, 'get-lobby-state', { code });
  if (start) await ok(host, 'start-game', { code });
  return { host, guest, code };
}
const refresh = (client, code) => ok(client, 'get-lobby-state', { code });
function eventWhere(client, event, predicate, timeout = 2000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { client.socket.off(event, listener); reject(new Error('Event timeout: ' + event)); }, timeout);
    function listener(value) { if (predicate(value)) { clearTimeout(timer); client.socket.off(event, listener); resolve(value); } }
    client.socket.on(event, listener);
  });
}

test('lobby code, default settings and idempotent create', async () => {
  const host = await connect();
  await ok(host, 'create-lobby', '  Host  ');
  const code = host.lobby.code;
  assert.match(code, /^[A-Z0-9]{6}$/);
  assert.equal(host.lobby.hostId, id(host));
  assert.equal(host.lobby.players[0].name, 'Host');
  assert.equal(host.lobby.gameSettings.initialBalance, 1500);
  await ok(host, 'create-lobby', 'Host');
  assert.equal(host.lobby.code, code);
});
test('empty names, malformed requests and unknown lobbies rejected without crashing', async () => {
  const client = await connect();
  await rejected(client, 'create-lobby', '   ');
  await rejected(client, 'join-lobby', null);
  await rejected(client, 'join-lobby', { code: 'ZZZZZZ', name: 'Guest' });
  await rejected(client, 'transfer-money', []);
  await rejected(client, 'bank-action', null);
  await ok(client, 'create-lobby', 'Still alive');
});
test('join normalizes lowercase and whitespace; duplicate membership prevented', async () => {
  const { host, guest, code } = await fixture(false);
  await ok(guest, 'join-lobby', { code: ' ' + code.toLowerCase() + ' ', name: 'Guest again' });
  assert.equal(guest.lobby.players.length, 2);
  const extra = await connect();
  await ok(extra, 'join-lobby', { code: code.toLowerCase(), name: 'Third' });
  await refresh(host, code);
  assert.equal(host.lobby.players.length, 3);
  assert.equal(new Set(host.lobby.gameSettings.turnOrder).size, 3);
});
test('only host changes settings; invalid values and turn orders rejected', async () => {
  const { host, guest, code } = await fixture(false);
  const settings = { initialBalance: 2000, firstPlayer: id(guest), turnOrder: [id(guest), id(host)], quickButtons: [25, 75, 150] };
  await rejected(guest, 'update-game-settings', { code, gameSettings: settings });
  await rejected(host, 'update-game-settings', { code, gameSettings: { initialBalance: -1 } });
  await rejected(host, 'update-game-settings', { code, gameSettings: { turnOrder: [id(host), id(host)] } });
  await rejected(host, 'update-game-settings', { code, gameSettings: { firstPlayer: 'outsider' } });
  await rejected(host, 'update-game-settings', { code, gameSettings: { quickButtons: [50, -1, 200] } });
  await ok(host, 'update-game-settings', { code, gameSettings: settings });
  assert.deepEqual(host.lobby.gameSettings, settings);
  await ok(host, 'start-game', { code });
  assert.equal(host.game.currentTurn, id(guest));
  assert.equal(host.game.balances[id(host)], 2000);
});
test('start requires host and two connected players', async () => {
  const host = await connect();
  await ok(host, 'create-lobby', 'Host');
  const code = host.lobby.code;
  await rejected(host, 'start-game', { code });
  const guest = await connect();
  await ok(guest, 'join-lobby', { code, name: 'Guest' });
  await rejected(guest, 'start-game', { code });
  const update = eventWhere(host, 'game-updated', game => game.code === code);
  await ok(host, 'start-game', { code });
  assert.equal((await update).balances[id(guest)], 1500);
  await refresh(guest, code);
  assert.equal(guest.game.currentTurn, id(host));
});
test('started games reject late joins, restart and setting changes', async () => {
  const { host, code } = await fixture();
  const outsider = await connect();
  await rejected(outsider, 'join-lobby', { code, name: 'Late' });
  await rejected(host, 'start-game', { code });
  await rejected(host, 'update-game-settings', { code, gameSettings: { initialBalance: 999 } });
  assert.equal(host.game.balances[id(host)], 1500);
});
test('transfer synchronizes balances and history with unique transaction IDs', async () => {
  const { host, guest, code } = await fixture();
  await ok(host, 'transfer-money', { code, from: id(host), to: id(guest), amount: 100 });
  await ok(host, 'transfer-money', { code, from: id(host), to: id(guest), amount: 100 });
  await refresh(guest, code);
  assert.equal(guest.game.balances[id(host)], 1300);
  assert.equal(guest.game.balances[id(guest)], 1700);
  assert.equal(guest.history.length, 2);
  assert.notEqual(guest.history[0].id, guest.history[1].id);
});
test('negative, zero, fractional, nonnumeric and oversized transfers rejected', async () => {
  const { host, guest, code } = await fixture();
  for (const amount of [-100, 0, 1.5, '100', null, 1e20]) {
    await rejected(host, 'transfer-money', { code, from: id(host), to: id(guest), amount });
  }
  await rejected(host, 'transfer-money', { code, from: id(host), to: 'missing', amount: 10 });
  await rejected(host, 'transfer-money', { code, from: id(host), to: id(host), amount: 10 });
  await rejected(host, 'transfer-money', { code, from: id(host), to: id(guest), amount: 2000 });
  assert.equal(host.game.balances[id(host)], 1500);
  assert.equal(host.game.history.length, 0);
});
test('outsiders cannot read state, transfer, bank or end turn', async () => {
  const { host, guest, code } = await fixture();
  const outsider = await connect();
  await rejected(outsider, 'get-lobby-state', { code });
  await rejected(outsider, 'get-game-state', { code });
  await rejected(outsider, 'transfer-money', { code, from: id(host), to: id(guest), amount: 100 });
  await rejected(outsider, 'bank-action', { code, playerId: id(host), amount: 100, action: 'add' });
  await rejected(outsider, 'end-turn', { code });
  await refresh(host, code);
  assert.equal(host.game.balances[id(host)], 1500);
  assert.equal(host.game.currentTurn, id(host));
});
test('members cannot impersonate another player or act out of turn', async () => {
  const { host, guest, code } = await fixture();
  await rejected(guest, 'transfer-money', { code, from: id(host), to: id(guest), amount: 10 });
  await rejected(guest, 'bank-action', { code, playerId: id(host), amount: 10, action: 'add' });
  await rejected(guest, 'transfer-money', { code, from: id(guest), to: id(host), amount: 10 });
  await rejected(guest, 'end-turn', { code });
});
test('bank add/remove validate amounts, action and available balance', async () => {
  const { host, code } = await fixture();
  await ok(host, 'bank-action', { code, playerId: id(host), amount: 200, action: 'add' });
  await ok(host, 'bank-action', { code, playerId: id(host), amount: 50, action: 'remove' });
  assert.equal(host.game.balances[id(host)], 1650);
  for (const [amount, action] of [[-1, 'add'], [1.1, 'add'], [2000, 'remove'], [10, 'invalid']]) {
    await rejected(host, 'bank-action', { code, playerId: id(host), amount, action });
  }
  assert.equal(host.game.history.length, 2);
});
test('turns alternate and only host can undo latest or selected transactions', async () => {
  const { host, guest, code } = await fixture();
  await ok(host, 'transfer-money', { code, from: id(host), to: id(guest), amount: 100 });
  const transactionId = host.game.history[0].id;
  await ok(host, 'bank-action', { code, playerId: id(host), amount: 50, action: 'add' });
  await rejected(guest, 'undo-transaction', { code });
  await rejected(guest, 'undo-specific-transaction', { code, transactionId });
  await ok(host, 'undo-specific-transaction', { code, transactionId });
  assert.equal(host.game.balances[id(host)], 1550);
  await ok(host, 'undo-transaction', { code });
  assert.equal(host.game.balances[id(host)], 1500);
  assert.equal(host.game.history.length, 0);
  await ok(host, 'end-turn', { code });
  await refresh(guest, code);
  assert.equal(guest.game.currentTurn, id(guest));
  await ok(guest, 'end-turn', { code });
  assert.equal(guest.game.currentTurn, id(host));
});
test('undo cannot create negative balances', async () => {
  const { host, guest, code } = await fixture();
  await ok(host, 'bank-action', { code, playerId: id(host), amount: 2000, action: 'add' });
  const transactionId = host.game.history[0].id;
  await ok(host, 'transfer-money', { code, from: id(host), to: id(guest), amount: 3000 });
  await rejected(host, 'undo-specific-transaction', { code, transactionId });
  assert.equal(host.game.balances[id(host)], 500);
  assert.equal(host.game.history.length, 2);
});
test('kick removes membership and room subscription; host cannot kick self', async () => {
  const { host, guest, code } = await fixture(false);
  await rejected(guest, 'kick-player', { code, playerId: id(host) });
  await rejected(host, 'kick-player', { code, playerId: id(host) });
  const kicked = eventWhere(guest, 'kicked', message => message.code === code);
  await ok(host, 'kick-player', { code, playerId: id(guest) });
  await kicked;
  await rejected(guest, 'get-lobby-state', { code });
  const extra = await connect();
  await ok(extra, 'join-lobby', { code, name: 'New' });
  const updates = guest.updates;
  await ok(host, 'start-game', { code });
  // ACK from the kicked socket is a barrier for any already delivered messages.
  await ok(guest, 'restore-session');
  assert.equal(guest.updates, updates);
  assert.equal(host.lobby.players.length, 2);
  await rejected(host, 'kick-player', { code, playerId: id(extra) });
});
test('refresh restores stable identity, host, balance, history and room updates', async () => {
  const { host, guest, code } = await fixture();
  await ok(host, 'bank-action', { code, playerId: id(host), amount: 100, action: 'add' });
  const token = host.session.sessionToken;
  host.socket.disconnect();
  const restored = await connect(token);
  await refresh(restored, code);
  assert.equal(id(restored), id(host));
  assert.equal(restored.lobby.hostId, id(host));
  assert.equal(restored.lobby.players.length, 2);
  assert.equal(restored.game.balances[id(host)], 1600);
  assert.equal(restored.game.history.length, 1);
  const synced = eventWhere(restored, 'game-updated', game => game.currentTurn === id(guest));
  await ok(restored, 'end-turn', { code });
  await synced;
});
test('stolen player ID without session token cannot restore identity', async () => {
  const { host, code } = await fixture();
  const outsider = await connect(id(host));
  assert.notEqual(id(outsider), id(host));
  await rejected(outsider, 'get-lobby-state', { code });
});
test('host disconnect hands over host and current turn after grace; history names remain', async () => {
  const { host, guest, code } = await fixture();
  await ok(host, 'bank-action', { code, playerId: id(host), amount: 50, action: 'add' });
  const recovered = eventWhere(guest, 'game-updated', game => game.currentTurn === id(guest));
  host.socket.disconnect();
  await recovered;
  await refresh(guest, code);
  assert.equal(guest.lobby.hostId, id(guest));
  assert.equal(guest.lobby.players.find(player => player.id === id(host)).name, 'Host');
  assert.equal(guest.lobby.players.find(player => player.id === id(host)).connected, false);
  const restored = await connect(host.session.sessionToken);
  await refresh(restored, code);
  assert.equal(restored.game.balances[id(host)], 1550);
  assert.equal(restored.lobby.hostId, id(guest));
  assert.equal(restored.game.currentTurn, id(guest));
});
test('pregame disconnected player blocks start and can be removed', async () => {
  const { host, guest, code } = await fixture(false);
  const disconnected = eventWhere(host, 'lobby-updated', lobby => lobby.players.some(player => player.id === id(guest) && !player.connected));
  guest.socket.disconnect();
  await disconnected;
  await rejected(host, 'start-game', { code });
  await ok(host, 'kick-player', { code, playerId: id(guest) });
  const extra = await connect();
  await ok(extra, 'join-lobby', { code, name: 'New' });
  await ok(host, 'start-game', { code });
});
test('room capacity is enforced', async () => {
  const host = await connect();
  await ok(host, 'create-lobby', 'Host');
  const code = host.lobby.code;
  for (let n = 0; n < 7; n++) { const guest = await connect(); await ok(guest, 'join-lobby', { code, name: 'Guest ' + n }); }
  const extra = await connect();
  await rejected(extra, 'join-lobby', { code, name: 'Ninth' });
});
test('configured local origins work and unrelated browser origins are denied', async () => {
  for (const origin of ['http://localhost:3000', 'http://192.168.1.3:3000', 'http://10.0.0.5:3000']) {
    const response = await fetch(url + '/socket.io/?EIO=4&transport=polling', { headers: { Origin: origin } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('access-control-allow-origin'), origin);
  }
  const response = await fetch(url + '/socket.io/?EIO=4&transport=polling', { headers: { Origin: 'https://unrelated.example' } });
  assert.equal(response.status, 403);
});
test('leaving a pregame lobby transfers host and permits a new lobby', async () => {
  const { host, guest, code } = await fixture(false);
  await ok(host, 'leave-lobby', { code });
  await refresh(guest, code);
  assert.equal(guest.lobby.hostId, id(guest));
  assert.deepEqual(guest.lobby.gameSettings.turnOrder, [id(guest)]);
  assert.equal(guest.lobby.gameSettings.firstPlayer, id(guest));
  await rejected(host, 'get-lobby-state', { code });
  await ok(host, 'create-lobby', 'New game');
  assert.notEqual(host.lobby.code, code);
});
test('leaving an active game retains history, advances turn and revokes membership', async () => {
  const { host, guest, code } = await fixture();
  await ok(host, 'bank-action', { code, playerId: id(host), amount: 100, action: 'add' });
  await ok(host, 'leave-lobby', { code });
  await refresh(guest, code);
  assert.equal(guest.lobby.hostId, id(guest));
  assert.equal(guest.game.currentTurn, id(guest));
  assert.equal(guest.lobby.players.find(player => player.id === id(host)).name, 'Host');
  assert.equal(guest.game.balances[id(host)], 1600);
  await rejected(host, 'join-lobby', { code, name: 'Returning' });
  await rejected(host, 'end-turn', { code });
  await ok(host, 'create-lobby', 'New game');
  assert.notEqual(host.lobby.code, code);
});
test('a replacement socket restores one session without marking the player offline', async () => {
  const { host, guest, code } = await fixture();
  const replaced = once(host.socket, 'disconnect');
  const replacement = await connect(host.session.sessionToken);
  await replaced;
  await refresh(replacement, code);
  assert.equal(replacement.lobby.players.find(player => player.id === id(host)).connected, true);
  assert.equal(replacement.lobby.players.length, 2);
  assert.equal(replacement.lobby.hostId, id(host));
  await refresh(guest, code);
  assert.equal(guest.lobby.hostId, id(host));
});
test('deployment health endpoint exposes no game or session data', async () => {
  const response = await fetch(url + '/health');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok' });
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

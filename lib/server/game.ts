import { createHash, randomInt, randomUUID } from "crypto";
import type { GameSettings, GameState, LobbyState, Transaction } from "../types";

const MONEY_LIMIT = 1_000_000_000;
export const PRESENCE_TIMEOUT = 30_000;
export const DISCONNECT_GRACE = 10_000;
const DAY = 86_400_000;
const READ_EVENTS = new Set(["connect", "poll", "restore-session", "get-lobby-state", "get-game-state"]);

interface Session {
  playerId: string;
  code?: string;
  lastSeen: number;
  receipts: { id: string; fingerprint: string }[];
  notice?: { code: string };
}
interface Room { lobby: LobbyState; game?: GameState; }
export interface StoredState {
  schema: 1;
  sessions: Record<string, Session>;
  rooms: Record<string, Room>;
}
export interface GameReply {
  ok: boolean;
  playerId: string;
  lobby: LobbyState | null;
  game: GameState | null;
  notice?: { code: string };
  error?: string;
  reason?: string;
  code?: string;
}
export class GameError extends Error {
  constructor(message: string, public reason = "INVALID_REQUEST", public status = 400) { super(message); }
}
function check(condition: unknown, message: string, reason?: string, status?: number): asserts condition {
  if (!condition) throw new GameError(message, reason, status);
}
function record(value: unknown): Record<string, unknown> {
  check(value && typeof value === "object" && !Array.isArray(value), "Geçersiz istek.");
  return value as Record<string, unknown>;
}
function codeOf(value: unknown) {
  check(typeof value === "string", "Geçersiz lobi kodu.");
  const code = value.trim().toUpperCase();
  check(/^[A-Z0-9]{6}$/.test(code), "Geçersiz lobi kodu.");
  return code;
}
function nameOf(value: unknown) {
  check(typeof value === "string" && value.trim().length > 0 && value.trim().length <= 40, "Adınız 1–40 karakter olmalı.");
  return value.trim();
}
function money(value: unknown, zero = false): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= (zero ? 0 : 1) && value <= MONEY_LIMIT;
}
function settingsOf(value: unknown, lobby: LobbyState): GameSettings {
  const input = { ...lobby.gameSettings, ...record(value) };
  const ids = lobby.players.map(player => player.id);
  check(money(input.initialBalance, true), "Geçersiz başlangıç bakiyesi.");
  check(Array.isArray(input.turnOrder) && input.turnOrder.length === ids.length && new Set(input.turnOrder).size === ids.length && input.turnOrder.every(id => ids.includes(id)), "Geçersiz oyuncu sırası.");
  check(ids.includes(input.firstPlayer), "Geçersiz ilk oyuncu.");
  check(Array.isArray(input.quickButtons) && input.quickButtons.length === 3 && input.quickButtons.every(value => money(value)), "Hızlı tutarlar pozitif tam sayı olmalı.");
  return { initialBalance: input.initialBalance, firstPlayer: input.firstPlayer, turnOrder: [...input.turnOrder], quickButtons: [...input.quickButtons] as [number, number, number] };
}
function nextPlayer(room: Room, current: string) {
  const order = room.lobby.gameSettings.turnOrder;
  const index = order.indexOf(current);
  for (let offset = 1; offset <= order.length; offset++) {
    const id = order[(index + offset) % order.length];
    if (room.lobby.players.some(player => player.id === id && player.connected)) return id;
  }
  return "";
}
function recover(room: Room, playerId: string) {
  if (room.lobby.hostId === playerId) room.lobby.hostId = room.lobby.players.find(player => player.connected)?.id || playerId;
  if (room.game?.currentTurn === playerId) room.game.currentTurn = nextPlayer(room, playerId);
}
function sweep(state: StoredState, now: number) {
  const sessionsByPlayer = new Map(Object.values(state.sessions).map(session => [session.playerId, session]));
  for (const [code, room] of Object.entries(state.rooms)) {
    const members = Object.values(state.sessions).filter(session => session.code === code);
    if (!members.some(session => now - session.lastSeen < DAY)) { delete state.rooms[code]; continue; }
    for (const player of room.lobby.players) {
      const session = sessionsByPlayer.get(player.id);
      const age = session?.code === code ? now - session.lastSeen : Infinity;
      player.connected = age < PRESENCE_TIMEOUT;
    }
    for (const player of room.lobby.players) {
      const session = sessionsByPlayer.get(player.id);
      if (!player.connected && (!session || session.code !== code || now - session.lastSeen >= PRESENCE_TIMEOUT + DISCONNECT_GRACE)) recover(room, player.id);
    }
  }
  for (const [key, session] of Object.entries(state.sessions)) {
    if (now - session.lastSeen >= DAY) delete state.sessions[key];
    else if (session.code && !state.rooms[session.code]) session.code = undefined;
  }
}
function generateCode(state: StoredState) {
  let code: string;
  do { code = Array.from({ length: 6 }, () => "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"[randomInt(36)]).join(""); }
  while (state.rooms[code]);
  return code;
}
export function emptyState(): StoredState { return { schema: 1, sessions: {}, rooms: {} }; }

/** Runs on a fresh store snapshot. The caller commits it with compare-and-set. */
export function execute(state: StoredState, event: string, payload: unknown, token: string, requestId: string | undefined, now = Date.now()): GameReply {
  check(/^[a-f0-9]{64}$/.test(token), "Oturum doğrulanamadı. Sayfayı yenileyin.", "UNAUTHORIZED", 401);
  sweep(state, now);
  const key = createHash("sha256").update(token).digest("hex");
  let session = state.sessions[key];
  if (!session && event === "connect") {
    check(Object.keys(state.sessions).length < 1000, "Şu anda yeni oturum açılamıyor. Daha sonra deneyin.");
    session = { playerId: randomUUID(), lastSeen: now, receipts: [] };
    state.sessions[key] = session;
  }
  check(session, "Oturum süresi doldu. Sayfayı yenileyin.", "UNAUTHORIZED", 401);
  if (now - session.lastSeen >= 5000) session.lastSeen = now;
  const restoredRoom = session.code ? state.rooms[session.code] : undefined;
  const restoredPlayer = restoredRoom?.lobby.players.find(player => player.id === session.playerId);
  if (restoredRoom && restoredPlayer && !restoredPlayer.connected) {
    session.lastSeen = now;
    restoredPlayer.connected = true;
    const hostSession = Object.values(state.sessions).find(member => member.playerId === restoredRoom.lobby.hostId && member.code === session.code);
    const hostGraceExpired = !hostSession || now - hostSession.lastSeen >= PRESENCE_TIMEOUT + DISCONNECT_GRACE;
    if (hostGraceExpired && !restoredRoom.lobby.players.some(player => player.id === restoredRoom.lobby.hostId && player.connected)) restoredRoom.lobby.hostId = session.playerId;
    if (restoredRoom.game && !restoredRoom.game.currentTurn) restoredRoom.game.currentTurn = session.playerId;
  }
  const reply = (extra: Partial<GameReply> = {}): GameReply => {
    const room = session.code ? state.rooms[session.code] : undefined;
    return { ok: true, playerId: session.playerId, lobby: room?.lobby || null, game: room?.game || null, ...extra };
  };
  const member = (input: Record<string, unknown>, host = false) => {
    const code = codeOf(input.code), room = state.rooms[code];
    check(room, "Lobi bulunamadı.", "NOT_FOUND", 404);
    check(session.code === code && room.lobby.players.some(player => player.id === session.playerId), "Lobiye katılmak için adınızı girin.", "NOT_MEMBER", 403);
    check(!host || room.lobby.hostId === session.playerId, "Bu işlemi yalnızca kurucu yapabilir.", "FORBIDDEN", 403);
    return room;
  };
  const current = (input: Record<string, unknown>, ownId?: unknown) => {
    const room = member(input), game = room.game;
    check(game, "Oyun henüz başlamadı.", "NOT_STARTED");
    check(ownId === undefined || ownId === session.playerId, "Başka oyuncu adına işlem yapamazsınız.", "FORBIDDEN", 403);
    check(game.currentTurn === session.playerId, "Sıra sizde değil.", "FORBIDDEN", 403);
    return { room, game };
  };
  try {
    const mutation = !READ_EVENTS.has(event);
    const fingerprint = createHash("sha256").update(JSON.stringify([event, payload ?? null])).digest("hex");
    if (mutation) {
      check(typeof requestId === "string" && /^[a-f0-9-]{32,64}$/i.test(requestId), "İşlem kimliği eksik.");
      const previous = session.receipts.find(receipt => receipt.id === requestId);
      if (previous) { check(previous.fingerprint === fingerprint, "İşlem kimliği başka bir istekte kullanılmış."); return reply(); }
    }
    switch (event) {
      case "connect": case "poll": case "restore-session": break;
      case "get-lobby-state": member(record(payload)); break;
      case "get-game-state": check(member(record(payload)).game, "Oyun henüz başlamadı.", "NOT_STARTED"); break;
      case "create-lobby": {
        if (session.code && state.rooms[session.code]) break;
        const name = nameOf(payload), code = generateCode(state), id = session.playerId;
        check(Object.keys(state.rooms).length < 100, "Şu anda yeni lobi açılamıyor.");
        state.rooms[code] = { lobby: { code, hostId: id, started: false, players: [{ id, name, connected: true }], gameSettings: { initialBalance: 1500, firstPlayer: id, turnOrder: [id], quickButtons: [50, 100, 200] } } };
        session.code = code;
        break;
      }
      case "join-lobby": {
        const input = record(payload), code = codeOf(input.code), name = nameOf(input.name), room = state.rooms[code];
        check(room, "Lobi bulunamadı.", "NOT_FOUND", 404);
        check(!session.code || session.code === code, "Önce mevcut lobiden ayrılın.");
        if (session.code === code) break;
        check(!room.lobby.started, "Oyun başladı; yeni oyuncu katılamaz.");
        check(room.lobby.players.length < 8, "Lobi dolu (en fazla 8 oyuncu).");
        room.lobby.players.push({ id: session.playerId, name, connected: true });
        room.lobby.gameSettings.turnOrder.push(session.playerId);
        session.code = code;
        break;
      }
      case "leave-lobby": {
        const room = member(record(payload)), id = session.playerId;
        session.code = undefined;
        room.lobby.players.find(player => player.id === id)!.connected = false;
        recover(room, id);
        if (!room.lobby.started) {
          room.lobby.players = room.lobby.players.filter(player => player.id !== id);
          room.lobby.gameSettings.turnOrder = room.lobby.gameSettings.turnOrder.filter(playerId => playerId !== id);
          if (!room.lobby.players.length) { delete state.rooms[room.lobby.code]; break; }
          if (!room.lobby.players.some(player => player.id === room.lobby.hostId)) room.lobby.hostId = room.lobby.players[0].id;
          if (room.lobby.gameSettings.firstPlayer === id) room.lobby.gameSettings.firstPlayer = room.lobby.hostId;
        }
        break;
      }
      case "update-game-settings": {
        const input = record(payload), room = member(input, true);
        check(!room.lobby.started, "Oyun başladıktan sonra ayarlar değiştirilemez.");
        room.lobby.gameSettings = settingsOf(input.gameSettings, room.lobby);
        break;
      }
      case "start-game": {
        const room = member(record(payload), true), lobby = room.lobby;
        check(!lobby.started, "Oyun zaten başladı.");
        check(lobby.players.length >= 2 && lobby.players.every(player => player.connected), "En az iki bağlı oyuncu gerekiyor. Bağlantısı kesilenleri bekleyin veya çıkarın.");
        const settings = settingsOf(lobby.gameSettings, lobby);
        lobby.started = true;
        room.game = { code: lobby.code, currentTurn: settings.firstPlayer, balances: Object.fromEntries(lobby.players.map(player => [player.id, settings.initialBalance])), history: [], gameSettings: settings };
        break;
      }
      case "transfer-money": {
        const input = record(payload), { room, game } = current(input, input.from);
        check(input.from === session.playerId, "Geçersiz gönderen.");
        check(typeof input.to === "string" && input.to !== session.playerId && room.lobby.players.some(player => player.id === input.to), "Geçersiz alıcı.");
        check(money(input.amount), "Tutar pozitif tam sayı olmalı.");
        check(game.balances[session.playerId] >= input.amount, "Bakiye yetersiz.");
        check(game.balances[input.to] + input.amount <= MONEY_LIMIT, "Bakiye sınırı aşılıyor.");
        game.balances[session.playerId] -= input.amount;
        game.balances[input.to] += input.amount;
        game.history.push({ id: randomUUID(), action: "transfer", details: { from: session.playerId, to: input.to, amount: input.amount } });
        break;
      }
      case "bank-action": {
        const input = record(payload), { game } = current(input, input.playerId);
        check(input.playerId === session.playerId, "Geçersiz oyuncu.");
        check(money(input.amount), "Tutar pozitif tam sayı olmalı.");
        check(input.action === "add" || input.action === "remove", "Geçersiz banka işlemi.");
        const balance = game.balances[session.playerId] + (input.action === "add" ? input.amount : -input.amount);
        check(money(balance, true), "Bakiye yetersiz veya bakiye sınırı aşılıyor.");
        game.balances[session.playerId] = balance;
        game.history.push({ id: randomUUID(), action: input.action === "add" ? "bank-add" : "bank-remove", details: { playerId: session.playerId, amount: input.amount } });
        break;
      }
      case "end-turn": { const { room, game } = current(record(payload)); game.currentTurn = nextPlayer(room, game.currentTurn); break; }
      case "undo-transaction": case "undo-specific-transaction": {
        const input = record(payload), room = member(input, true), game = room.game;
        check(game, "Oyun henüz başlamadı.");
        const index = event === "undo-transaction" ? game.history.length - 1 : game.history.findIndex(transaction => transaction.id === input.transactionId);
        check(index >= 0, "İşlem bulunamadı.");
        const transaction: Transaction = game.history[index], balances = { ...game.balances };
        if (transaction.action === "transfer") { balances[transaction.details.from] += transaction.details.amount; balances[transaction.details.to] -= transaction.details.amount; }
        else balances[transaction.details.playerId] += transaction.action === "bank-add" ? -transaction.details.amount : transaction.details.amount;
        check(Object.values(balances).every(value => money(value, true)), "Bu geri alma bakiyeyi geçersiz yapar. Önce daha yeni işlemleri geri alın.");
        game.balances = balances;
        game.history.splice(index, 1);
        break;
      }
      case "kick-player": {
        const input = record(payload), room = member(input, true), lobby = room.lobby;
        check(!lobby.started, "Başlamış oyundan oyuncu çıkarılamaz.");
        check(typeof input.playerId === "string" && input.playerId !== session.playerId && lobby.players.some(player => player.id === input.playerId), "Geçersiz oyuncu.");
        for (const target of Object.values(state.sessions)) if (target.playerId === input.playerId) { target.code = undefined; target.notice = { code: lobby.code }; }
        lobby.players = lobby.players.filter(player => player.id !== input.playerId);
        lobby.gameSettings.turnOrder = lobby.gameSettings.turnOrder.filter(id => id !== input.playerId);
        if (lobby.gameSettings.firstPlayer === input.playerId) lobby.gameSettings.firstPlayer = lobby.hostId;
        break;
      }
      default: throw new GameError("Bilinmeyen işlem.");
    }
    if (mutation) {
      session.receipts.push({ id: requestId!, fingerprint });
      session.receipts = session.receipts.slice(-50);
    }
    const notice = session.notice;
    session.notice = undefined;
    return reply(notice ? { notice } : {});
  } catch (error) {
    if (!(error instanceof GameError)) throw error;
    // A rejected action must not return a different lobby's state to an outsider.
    const inputCode = payload && typeof payload === "object" ? (payload as Record<string, unknown>).code : undefined;
    return reply({ ok: false, error: error.message, reason: error.reason, code: typeof inputCode === "string" ? inputCode.trim().toUpperCase() : undefined });
  }
}

import type { GameState, LobbyState, RoomError } from "./types";

interface Reply {
  ok: boolean;
  playerId?: string;
  lobby?: LobbyState | null;
  game?: GameState | null;
  notice?: { code: string };
  error?: string;
  reason?: string;
  code?: string;
}
type Events = {
  session: { playerId: string };
  connect: void;
  disconnect: void;
  connect_error: Error;
  "lobby-updated": LobbyState;
  "game-updated": GameState;
  "room-error": RoomError;
  "error-message": string;
  kicked: { code: string };
};
function randomKey(bytes = 32) {
  const values = new Uint8Array(bytes);
  crypto.getRandomValues(values);
  return Array.from(values, value => value.toString(16).padStart(2, "0")).join("");
}

/** A small same-origin client: commands update immediately; other players sync every two seconds. */
export class GameClient {
  connected = false;
  auth = { sessionToken: "", playerId: "" };
  private listeners = new Map<keyof Events, Set<(value: unknown) => void>>();
  private connecting = false;
  private timer?: ReturnType<typeof setTimeout>;
  private queue: Promise<unknown> = Promise.resolve();
  private lastLobby = "";
  private lastGame = "";
  private previousCode = "";

  constructor() {
    if (typeof window === "undefined") return;
    let token = "";
    try { token = sessionStorage.getItem("monopoly-session") || ""; } catch { /* Storage may be disabled. */ }
    if (!/^[a-f0-9]{64}$/.test(token)) token = randomKey();
    this.auth.sessionToken = token;
    try { sessionStorage.setItem("monopoly-session", token); } catch { /* Keep this tab's session in memory. */ }
  }
  on<K extends keyof Events>(event: K, listener: (value: Events[K]) => void) {
    let group = this.listeners.get(event);
    if (!group) this.listeners.set(event, group = new Set());
    group.add(listener as (value: unknown) => void);
    return this;
  }
  off<K extends keyof Events>(event: K, listener: (value: Events[K]) => void) {
    this.listeners.get(event)?.delete(listener as (value: unknown) => void);
    return this;
  }
  private dispatch<K extends keyof Events>(event: K, value: Events[K]) {
    this.listeners.get(event)?.forEach(listener => listener(value));
  }
  private fail(error: unknown) {
    if (this.connected) { this.connected = false; this.dispatch("disconnect", undefined); }
    this.dispatch("connect_error", error instanceof Error ? error : new Error("Bağlantı kurulamadı."));
  }
  private apply(reply: Reply, force = false, leaving = false) {
    if (reply.playerId) {
      this.auth.playerId = reply.playerId;
      this.dispatch("session", { playerId: reply.playerId });
    }
    if (!this.connected) { this.connected = true; this.dispatch("connect", undefined); }
    if (reply.notice || (!reply.lobby && this.previousCode && !leaving)) this.dispatch("kicked", reply.notice || { code: this.previousCode });
    this.previousCode = reply.lobby?.code || "";
    const lobby = JSON.stringify(reply.lobby || null), game = JSON.stringify(reply.game || null);
    if (reply.lobby && (force || lobby !== this.lastLobby)) this.dispatch("lobby-updated", reply.lobby);
    if (reply.game && (force || game !== this.lastGame)) this.dispatch("game-updated", reply.game);
    this.lastLobby = lobby;
    this.lastGame = game;
  }
  private request(event: string, payload?: unknown): Promise<Reply> {
    const requestId = randomKey(16);
    const execute = async () => {
      let lastError: unknown;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const response = await fetch("/api/game", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.auth.sessionToken}` },
            body: JSON.stringify({ event, payload, requestId }),
            cache: "no-store",
            signal: AbortSignal.timeout(10_000),
          });
          const reply = await response.json() as Reply;
          if (!response.ok) {
            if (reply.reason === "UNAVAILABLE" && attempt === 0) continue;
            throw new Error(reply.error || "Oyuna ulaşılamıyor.");
          }
          if (typeof reply.ok !== "boolean") throw new Error("Oyuna ulaşılamıyor.");
          return reply;
        } catch (error) {
          lastError = error;
          if (error instanceof Error && error.name !== "TypeError" && error.name !== "TimeoutError") break;
        }
      }
      throw lastError;
    };
    const pending = this.queue.then(execute, execute);
    this.queue = pending.catch(() => undefined);
    return pending;
  }
  private schedule() {
    clearTimeout(this.timer);
    if (this.connected && !this.previousCode) return;
    this.timer = setTimeout(async () => {
      try {
        const reconnect = !this.connected;
        const reply = await this.request(reconnect ? "connect" : "poll");
        if (!reply.ok) throw new Error(reply.error);
        this.apply(reply, reconnect);
      } catch (error) { this.fail(error); }
      finally { this.schedule(); }
    }, typeof document !== "undefined" && document.hidden ? 5000 : 2000);
  }
  connect() {
    if (typeof window === "undefined" || this.connected || this.connecting) return;
    this.connecting = true;
    void this.request("connect").then(reply => {
      if (!reply.ok) throw new Error(reply.error);
      this.apply(reply, true);
    }).catch(error => this.fail(error)).finally(() => { this.connecting = false; this.schedule(); });
  }
  emit(event: string, payload?: unknown, acknowledge?: (result: { ok: boolean; error?: string }) => void) {
    if (!this.connected) { acknowledge?.({ ok: false, error: "Bağlantı yok." }); return; }
    void this.request(event, payload).then(reply => {
      this.apply(reply, ["restore-session", "get-lobby-state", "get-game-state", "create-lobby", "join-lobby"].includes(event), event === "leave-lobby");
      if (!reply.ok) {
        if (event === "get-lobby-state" || event === "get-game-state") this.dispatch("room-error", { code: reply.code || "", reason: reply.reason || "INVALID_REQUEST", message: reply.error || "İşlem başarısız." });
        else this.dispatch("error-message", reply.error || "İşlem başarısız.");
      }
      this.schedule();
      acknowledge?.({ ok: reply.ok, error: reply.error });
    }).catch(error => {
      this.fail(error);
      acknowledge?.({ ok: false, error: error instanceof Error ? error.message : "Bağlantı yok." });
    });
  }
}
let connection: GameClient | undefined;
export const getGameClient = () => connection ||= new GameClient();
export const getPlayerId = () => getGameClient().auth.playerId;

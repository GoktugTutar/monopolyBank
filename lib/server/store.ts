import { emptyState, execute, GameError, type GameReply, type StoredState } from "./game";

export interface StateStore {
  read(): Promise<string | null>;
  compareAndSet(previous: string | null, next: string): Promise<boolean>;
}
export class MemoryStore implements StateStore {
  private value: string | null = null;
  async read() { return this.value; }
  async compareAndSet(previous: string | null, next: string) {
    if (this.value !== previous) return false;
    this.value = next;
    return true;
  }
}
const CAS = `local current = redis.call('GET', KEYS[1])
if (current or '') ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2], 'EX', 604800)
return 1`;
export class RedisStore implements StateStore {
  constructor(private url: string, private token: string, private key: string) {}
  private async command<T>(command: (string | number)[]): Promise<T> {
    const response = await fetch(this.url, { method: "POST", headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" }, body: JSON.stringify(command), cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(`Store HTTP ${response.status}`);
    const result = await response.json() as { result?: T; error?: string };
    if (result.error) throw new Error("Store command failed");
    return result.result as T;
  }
  read() { return this.command<string | null>(["GET", this.key]); }
  async compareAndSet(previous: string | null, next: string) {
    return await this.command<number>(["EVAL", CAS, 1, this.key, previous || "", next]) === 1;
  }
}
const local = globalThis as typeof globalThis & { monopolyStore?: MemoryStore };
let redis: RedisStore | undefined;
export function getStore(): StateStore {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) return redis ||= new RedisStore(url, token, process.env.GAME_STORE_KEY || `monopoly:${process.env.VERCEL_ENV || "development"}:v1`);
  if (process.env.VERCEL || process.env.GAME_STORE === "redis") throw new GameError("Oyun veritabanı henüz hazır değil. Lütfen daha sonra tekrar deneyin.", "STORE_NOT_CONFIGURED", 503);
  return local.monopolyStore ||= new MemoryStore();
}

/** Optimistic concurrency makes simultaneous requests and retries safe across Vercel instances. */
export async function runGame(store: StateStore, event: string, payload: unknown, token: string, requestId?: string, now = Date.now()): Promise<GameReply> {
  for (let attempt = 0; attempt < 12; attempt++) {
    const previous = await store.read();
    const state: StoredState = previous ? JSON.parse(previous) : emptyState();
    if (state.schema !== 1 || !state.sessions || !state.rooms) throw new Error("Invalid saved game schema");
    const reply = execute(state, event, payload, token, requestId, now);
    const next = JSON.stringify(state);
    if (next === previous || await store.compareAndSet(previous, next)) return reply;
  }
  throw new GameError("Oyun güncelleniyor. Lütfen tekrar deneyin.", "CONFLICT", 503);
}

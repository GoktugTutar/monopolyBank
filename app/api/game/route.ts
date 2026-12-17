import { metric } from "@vercel/functions";
import { GameError } from "../../../lib/server/game";
import { getStore, runGame } from "../../../lib/server/store";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
export async function POST(request: Request) {
  const started = performance.now();
  let outcome = "error";
  try {
    const origin = request.headers.get("origin");
    const url = new URL(request.url);
    const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || url.host;
    const protocol = request.headers.get("x-forwarded-proto") || url.protocol.replace(":", "");
    if (origin && origin !== `${protocol}://${host}`) throw new GameError("İstek kaynağı geçersiz.", "FORBIDDEN", 403);
    if (!request.headers.get("content-type")?.startsWith("application/json")) throw new GameError("JSON istek gerekiyor.");
    const raw = await request.text();
    if (raw.length > 16_384) throw new GameError("İstek çok büyük.", "INVALID_REQUEST", 413);
    let input: unknown;
    try { input = JSON.parse(raw); } catch { throw new GameError("Geçersiz istek."); }
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new GameError("Geçersiz istek.");
    const { event, payload, requestId } = input as Record<string, unknown>;
    if (typeof event !== "string" || (requestId !== undefined && typeof requestId !== "string")) throw new GameError("Geçersiz istek.");
    const token = request.headers.get("authorization")?.replace(/^Bearer /, "") || "";
    const reply = await runGame(getStore(), event, payload, token, requestId as string | undefined);
    outcome = reply.ok ? "success" : "rejected";
    return Response.json(reply, { headers });
  } catch (error) {
    if (error instanceof GameError) {
      outcome = error.status < 500 ? "rejected" : "unavailable";
      return Response.json({ ok: false, error: error.message, reason: error.reason }, { status: error.status, headers });
    }
    console.error("Game request failed", error instanceof Error ? error.name : "UnknownError");
    return Response.json({ ok: false, error: "Oyuna şu anda ulaşılamıyor. Yeniden deneyin.", reason: "UNAVAILABLE" }, { status: 503, headers });
  } finally {
    metric("monopoly.requests", 1, { outcome });
    metric("monopoly.duration_ms", performance.now() - started, { outcome });
  }
}

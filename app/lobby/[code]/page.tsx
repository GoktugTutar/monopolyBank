"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Lobby from "../../../components/Lobby";
import LobbyClient from "../../../components/LobbyClient";
import { useGameConnection } from "../../../lib/useGameConnection";
import type { GameState, LobbyState, RoomError } from "../../../lib/types";

export default function LobbyPage() {
  const params = useParams();
  const code = String(params.code || "").trim().toUpperCase();
  const router = useRouter();
  const { connection, playerId, connected, connectionError } = useGameConnection();
  const [lobby, setLobby] = useState<LobbyState | null>(null);
  const [error, setError] = useState("");
  const [needsJoin, setNeedsJoin] = useState(false);

  useEffect(() => {
    const onLobby = (updated: LobbyState) => {
      if (updated.code !== code) return;
      setError("");
      setNeedsJoin(false);
      setLobby(updated);
      if (updated.started) router.replace(`/game/${code}`);
    };
    const onGame = (game: GameState) => { if (game.code === code) router.replace(`/game/${code}`); };
    const onRoomError = (failure: RoomError) => {
      if (failure.code !== code) return;
      setError(failure.message);
      setNeedsJoin(failure.reason === "NOT_MEMBER");
    };
    const onError = (message: string) => setError(message);
    const onKick = () => { setLobby(null); setNeedsJoin(true); setError("Lobiden çıkarıldınız."); };
    connection.on("lobby-updated", onLobby);
    connection.on("game-updated", onGame);
    connection.on("room-error", onRoomError);
    connection.on("error-message", onError);
    connection.on("kicked", onKick);
    if (connected && playerId) connection.emit("get-lobby-state", { code });
    return () => {
      connection.off("lobby-updated", onLobby);
      connection.off("game-updated", onGame);
      connection.off("room-error", onRoomError);
      connection.off("error-message", onError);
      connection.off("kicked", onKick);
    };
  }, [connection, code, router, connected, playerId]);

  return <main className="flex flex-col items-center justify-center min-h-screen bg-gradient-to-br from-blue-400 via-purple-500 to-indigo-600 p-4">
    {(error || connectionError || !connected) && <p role="status" className="bg-white text-red-600 rounded p-3 mb-4">{error || connectionError || "Sunucuya bağlanılıyor..."}</p>}
    {needsJoin ? <LobbyClient initialCode={code} /> : lobby ? <Lobby lobby={lobby} /> : !error && <p className="text-white">Lobi yükleniyor ({code})...</p>}
    {error && !needsJoin && !lobby && <a href="/" className="bg-white rounded p-3">Ana sayfaya dön</a>}
  </main>;
}

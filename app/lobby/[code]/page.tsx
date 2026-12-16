"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Lobby from "../../../components/Lobby";
import LobbyClient from "../../../components/LobbyClient";
import { useSocket } from "../../../lib/useSocket";
import type { GameState, LobbyState, RoomError } from "../../../lib/types";

export default function LobbyPage() {
  const params = useParams();
  const code = String(params.code || "").trim().toUpperCase();
  const router = useRouter();
  const { socket, playerId, connected, connectionError } = useSocket();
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
    socket.on("lobby-updated", onLobby);
    socket.on("game-updated", onGame);
    socket.on("room-error", onRoomError);
    socket.on("error-message", onError);
    socket.on("kicked", onKick);
    if (connected && playerId) socket.emit("get-lobby-state", { code });
    return () => {
      socket.off("lobby-updated", onLobby);
      socket.off("game-updated", onGame);
      socket.off("room-error", onRoomError);
      socket.off("error-message", onError);
      socket.off("kicked", onKick);
    };
  }, [socket, code, router, connected, playerId]);

  return <main className="flex flex-col items-center justify-center min-h-screen bg-gradient-to-br from-blue-400 via-purple-500 to-indigo-600 p-4">
    {(error || connectionError || !connected) && <p role="status" className="bg-white text-red-600 rounded p-3 mb-4">{error || connectionError || "Sunucuya bağlanılıyor..."}</p>}
    {needsJoin ? <LobbyClient initialCode={code} /> : lobby ? <Lobby lobby={lobby} /> : !error && <p className="text-white">Lobi yükleniyor ({code})...</p>}
    {error && !needsJoin && !lobby && <a href="/" className="bg-white rounded p-3">Ana sayfaya dön</a>}
  </main>;
}

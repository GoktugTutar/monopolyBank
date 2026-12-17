"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useGameConnection } from "../../../lib/useGameConnection";
import type { GameState, LobbyState, RoomError } from "../../../lib/types";
import PlayerList from "../../../components/PlayerList";
import GameControls from "../../../components/GameControls";
import TransactionHistory from "../../../components/TransactionHistory";

export default function GamePage() {
  const params = useParams();
  const code = (Array.isArray(params.code) ? params.code[0] : params.code)?.trim().toUpperCase();

  const { connection, playerId, connected, connectionError } = useGameConnection();
  const router = useRouter();
  const [lobby, setLobby] = useState<LobbyState | null>(null);
  const [game, setGame] = useState<GameState | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!code) return;
    const onLobby = (updated: LobbyState) => {
      if (updated.code !== code) return;
      setLobby(updated);
      if (!updated.started) router.replace(`/lobby/${code}`);
    };
    const onGame = (updated: GameState) => {
      if (updated.code !== code) return;
      setGame(updated);
      setError("");
    };
    const onError = (message: string) => setError(message);
    const onRoomError = (failure: RoomError) => {
      if (failure.code === code) setError(failure.message);
    };
    connection.on("lobby-updated", onLobby);
    connection.on("game-updated", onGame);
    connection.on("error-message", onError);
    connection.on("room-error", onRoomError);
    if (connected && playerId) connection.emit("get-lobby-state", { code });
    return () => {
      connection.off("lobby-updated", onLobby);
      connection.off("game-updated", onGame);
      connection.off("error-message", onError);
      connection.off("room-error", onRoomError);
    };
  }, [connection, code, connected, playerId, router]);

  // ✅ Eğer URL'de code yoksa
  if (!code) {
    return (
      <main className="min-h-screen bg-gradient-to-br from-blue-100 to-purple-100 flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl shadow-2xl p-12 text-center transform transition-all duration-500">
          <div className="text-6xl mb-6">❌</div>
          <p className="text-2xl font-bold text-red-600">Geçersiz oyun kodu!</p>
          <p className="text-lg text-gray-500 mt-2">Lütfen geçerli bir oyun koduna sahip olduğunuzdan emin olun.</p>
        </div>
      </main>
    );
  }

  // ✅ Lobby veya game state henüz gelmediyse
  if (!lobby || !game) {
    return (
      <main className="min-h-screen bg-gradient-to-br from-blue-100 to-purple-100 flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl shadow-2xl p-12 text-center transform transition-all duration-500">
          <div className="animate-spin text-6xl mb-6">🔄</div>
          <p role="status" className="text-2xl font-bold text-blue-600">{error || connectionError || "Oyun yükleniyor..."}</p>
          {error && <a href={`/lobby/${code}`} className="block mt-4 underline">Lobiye dön</a>}
          <p className="text-lg text-gray-500 mt-2">Kod: <span className="font-mono font-bold">{code}</span></p>
        </div>
      </main>
    );
  }

  // ✅ Oyun ekranı render - Mobil Responsive Layout
  return (
    <main className="min-h-screen bg-gradient-to-br from-blue-100 via-purple-100 to-pink-100 p-2 md:p-4">
      <div className="max-w-7xl mx-auto min-h-screen">
        {(error || connectionError || !connected) && <p role="status" className="bg-white text-red-600 p-3 rounded mb-3">{error || connectionError || "Bağlantı kesildi. Yeniden bağlanılıyor..."}</p>}
        {/* Header */}
        <div className="mb-2 md:mb-4">
          <div className="bg-white rounded-xl md:rounded-2xl shadow-xl p-2 md:p-4">
            <button disabled={!connected} className="block ml-auto text-sm text-gray-600 underline" onClick={() => {
              connection.emit("leave-lobby", { code }, (result: { ok: boolean }) => {
                if (result.ok) router.replace("/");
              });
            }}>Oyundan ayrıl</button>
            <div className="flex items-center justify-center space-x-2 md:space-x-4">
              <h1 className="text-lg md:text-3xl font-bold text-gray-800">MONOPOLY BANK</h1>
              <div className="bg-gradient-to-r from-purple-500 to-blue-500 text-white px-2 md:px-4 py-1 md:py-2 rounded-full">
                <span className="font-mono font-bold text-sm md:text-lg">{code}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Main Layout - Mobile First */}
        <div className="space-y-3 lg:grid lg:grid-cols-2 lg:gap-3 lg:space-y-0 lg:h-[calc(100vh-6rem)] scale-90 origin-top">
          {/* Mobilde: Stack Layout, Desktop'ta: Sol Taraf - İki bölüm */}
          <div className="space-y-3 lg:grid lg:grid-rows-2 lg:gap-3 lg:space-y-0">
            {/* Oyuncular */}
            <div className="h-72 md:h-80 lg:min-h-0">
              <PlayerList
                players={lobby.players}
                balances={game.balances}
                currentTurn={game.currentTurn}
              />
            </div>

            {/* Transaction History */}
            <div className="h-72 md:h-80 lg:min-h-0">
              <TransactionHistory
                isHost={playerId === lobby.hostId}
                history={game.history}
                lobbyCode={lobby.code}
                players={lobby.players}
              />
            </div>
          </div>

          {/* Oyun Kontrolleri - Mobilde Tam Ekran */}
          <div className="min-h-[70vh] lg:min-h-0">
            <GameControls
              lobbyCode={lobby.code}
              currentPlayerId={game.currentTurn}
              myPlayerId={connected ? playerId : ""}
              players={lobby.players}
              quickButtons={game.gameSettings.quickButtons}
            />
          </div>
        </div>
      </div>
    </main>
  );
}
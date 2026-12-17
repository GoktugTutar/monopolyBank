"use client";

import { useEffect, useState } from "react";
import { getGameClient, getPlayerId } from "./gameClient";

export function useGameConnection() {
  const connection = getGameClient();
  const [playerId, setPlayerId] = useState(getPlayerId);
  const [connected, setConnected] = useState(connection.connected);
  const [connectionError, setConnectionError] = useState("");
  useEffect(() => {
    const onSession = ({ playerId }: { playerId: string }) => setPlayerId(playerId);
    const onConnect = () => { setConnected(true); setConnectionError(""); };
    const onDisconnect = () => setConnected(false);
    const onError = (error: Error) => { setConnected(false); setConnectionError(error.message || "Bağlantı yeniden deneniyor..."); };
    connection.on("session", onSession);
    connection.on("connect", onConnect);
    connection.on("disconnect", onDisconnect);
    connection.on("connect_error", onError);
    connection.connect();
    return () => {
      connection.off("session", onSession);
      connection.off("connect", onConnect);
      connection.off("disconnect", onDisconnect);
      connection.off("connect_error", onError);
    };
  }, [connection]);
  return { connection, playerId, connected, connectionError };
}

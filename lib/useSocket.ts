"use client";

import { useEffect, useState } from "react";
import { getPlayerId, getSocket } from "./socket";

export function useSocket() {
  const socket = getSocket();
  const [playerId, setPlayerId] = useState(getPlayerId);
  const [connected, setConnected] = useState(socket.connected);
  const [connectionError, setConnectionError] = useState("");
  useEffect(() => {
    const onSession = ({ playerId }: { playerId: string }) => setPlayerId(playerId);
    const onConnect = () => { setConnected(true); setConnectionError(""); };
    const onDisconnect = () => setConnected(false);
    const onError = () => { setConnected(false); setConnectionError("Sunucuya bağlanılamadı. Bağlantı yeniden deneniyor..."); };
    socket.on("session", onSession);
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("connect_error", onError);
    socket.connect();
    return () => {
      socket.off("session", onSession);
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("connect_error", onError);
    };
  }, [socket]);
  return { socket, playerId, connected, connectionError };
}

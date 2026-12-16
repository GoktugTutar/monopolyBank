import { io, Socket } from "socket.io-client";

let socket: Socket | null = null;

export const getSocket = (): Socket => {
  if (!socket) {
    const browser = typeof window !== "undefined";
    const url = process.env.NEXT_PUBLIC_SOCKET_URL || (browser ? `${window.location.protocol}//${window.location.hostname}:3001` : "http://localhost:3001");
    let sessionToken: string | null = null;
    if (browser) {
      try { sessionToken = window.sessionStorage.getItem("monopoly-session"); } catch { /* Storage may be disabled. */ }
    }
    socket = io(url, { autoConnect: false, auth: { sessionToken } });
    socket.on("session", ({ sessionToken, playerId }: { sessionToken: string; playerId: string }) => {
      socket!.auth = { sessionToken, playerId };
      try { window.sessionStorage.setItem("monopoly-session", sessionToken); } catch { /* Keep the active session in memory. */ }
    });
  }
  return socket;
};

export const getPlayerId = (): string => {
  const auth = getSocket().auth;
  return typeof auth === "object" && typeof auth.playerId === "string" ? auth.playerId : "";
};

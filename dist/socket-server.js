"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const http_1 = require("http");
const crypto_1 = require("crypto");
const socket_io_1 = require("socket.io");
const app = (0, express_1.default)();
app.get("/health", (_request, response) => {
    response.set("Cache-Control", "no-store").json({ status: "ok" });
});
const httpServer = (0, http_1.createServer)(app);
const configuredOrigins = process.env.CORS_ORIGINS?.split(",").map(value => value.trim());
function allowedOrigin(origin) {
    if (!origin)
        return true;
    if (configuredOrigins)
        return configuredOrigins.includes(origin);
    try {
        const url = new URL(origin);
        const host = url.hostname;
        const local = host === "localhost" || host === "127.0.0.1" || host === "[::1]" ||
            /^192\.168\.\d{1,3}\.\d{1,3}$/.test(host) || /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) ||
            /^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(host);
        return local && ["http:", "https:"].includes(url.protocol) && url.port === (process.env.FRONTEND_PORT || "3000");
    }
    catch {
        return false;
    }
}
const io = new socket_io_1.Server(httpServer, {
    cors: { origin: (origin, callback) => callback(null, allowedOrigin(origin)), methods: ["GET", "POST"] },
    allowRequest: (request, callback) => callback(null, allowedOrigin(request.headers.origin)),
});
const sessions = new Map();
const lobbies = new Map();
const games = new Map();
const disconnectTimers = new Map();
const graceMs = Number(process.env.DISCONNECT_GRACE_MS || 10000);
const MAX_MONEY = 1000000000;
class RoomFailure extends Error {
    constructor(message, reason = "INVALID_REQUEST") {
        super(message);
        this.reason = reason;
    }
}
function requireCondition(condition, message, reason) {
    if (!condition)
        throw new RoomFailure(message, reason);
}
function object(value) {
    requireCondition(value && typeof value === "object" && !Array.isArray(value), "Invalid request.");
    return value;
}
function codeOf(value) {
    requireCondition(typeof value === "string", "Invalid lobby code.");
    const code = value.trim().toUpperCase();
    requireCondition(/^[A-Z0-9]{6}$/.test(code), "Invalid lobby code.");
    return code;
}
function nameOf(value) {
    requireCondition(typeof value === "string" && value.trim().length > 0 && value.trim().length <= 40, "Enter a name between 1 and 40 characters.");
    return value.trim();
}
function validMoney(value, allowZero = false) {
    return typeof value === "number" && Number.isSafeInteger(value) && value >= (allowZero ? 0 : 1) && value <= MAX_MONEY;
}
function generateCode() {
    let code;
    do {
        code = Array.from({ length: 6 }, () => "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"[(0, crypto_1.randomInt)(36)]).join("");
    } while (lobbies.has(code));
    return code;
}
function publish(code) {
    const lobby = lobbies.get(code);
    if (lobby)
        io.to(code).emit("lobby-updated", lobby);
    const game = games.get(code);
    if (game) {
        io.to(code).emit("game-updated", game);
        io.to(code).emit("transaction-history", game.history);
    }
}
function sendState(socket, code) {
    socket.emit("lobby-updated", lobbies.get(code));
    const game = games.get(code);
    if (game) {
        socket.emit("game-updated", game);
        socket.emit("transaction-history", game.history);
    }
}
function nextConnected(lobby, current) {
    const order = lobby.gameSettings.turnOrder;
    const index = order.indexOf(current);
    for (let step = 1; step <= order.length; step++) {
        const id = order[(index + step) % order.length];
        if (lobby.players.some(player => player.id === id && player.connected))
            return id;
    }
    return "";
}
function recoverDisconnected(lobby, playerId) {
    if (!lobby.players.some(player => player.id === playerId && !player.connected))
        return;
    if (lobby.hostId === playerId)
        lobby.hostId = lobby.players.find(player => player.connected)?.id || playerId;
    const game = games.get(lobby.code);
    if (game?.currentTurn === playerId)
        game.currentTurn = nextConnected(lobby, playerId);
    publish(lobby.code);
}
function settingsOf(value, lobby) {
    const input = object(value);
    const settings = { ...lobby.gameSettings, ...input };
    const ids = lobby.players.map(player => player.id);
    requireCondition(validMoney(settings.initialBalance, true), "Invalid initial balance.");
    requireCondition(Array.isArray(settings.turnOrder) && settings.turnOrder.length === ids.length &&
        new Set(settings.turnOrder).size === ids.length && settings.turnOrder.every(id => ids.includes(id)), "Invalid turn order.");
    requireCondition(typeof settings.firstPlayer === "string" && ids.includes(settings.firstPlayer), "Invalid first player.");
    requireCondition(Array.isArray(settings.quickButtons) && settings.quickButtons.length === 3 && settings.quickButtons.every(value => validMoney(value)), "Invalid quick amounts.");
    return { initialBalance: settings.initialBalance, firstPlayer: settings.firstPlayer, turnOrder: [...settings.turnOrder], quickButtons: [...settings.quickButtons] };
}
io.use((socket, next) => {
    const supplied = socket.handshake.auth.sessionToken;
    let session = typeof supplied === "string" ? sessions.get(supplied) : undefined;
    if (!session) {
        session = { token: (0, crypto_1.randomBytes)(32).toString("hex"), playerId: (0, crypto_1.randomUUID)() };
        sessions.set(session.token, session);
    }
    socket.data.session = session;
    next();
});
io.on("connection", socket => {
    const session = socket.data.session;
    const previous = session.socketId && io.sockets.sockets.get(session.socketId);
    session.socketId = socket.id;
    if (previous)
        previous.disconnect(true);
    const timer = disconnectTimers.get(session.playerId);
    if (timer)
        clearTimeout(timer);
    disconnectTimers.delete(session.playerId);
    socket.emit("session", { sessionToken: session.token, playerId: session.playerId });
    if (session.code) {
        const lobby = lobbies.get(session.code);
        const player = lobby?.players.find(player => player.id === session.playerId);
        if (lobby && player) {
            player.connected = true;
            socket.join(lobby.code);
            if (!disconnectTimers.has(lobby.hostId) && !lobby.players.some(player => player.id === lobby.hostId && player.connected))
                lobby.hostId = player.id;
            const game = games.get(lobby.code);
            if (game && !game.currentTurn)
                game.currentTurn = player.id;
            publish(lobby.code);
        }
        else
            session.code = undefined;
    }
    function member(payload, hostOnly = false) {
        const code = codeOf(payload.code);
        const lobby = lobbies.get(code);
        requireCondition(lobby, "Lobby not found!", "NOT_FOUND");
        requireCondition(session.code === code && lobby.players.some(player => player.id === session.playerId), "Enter your name to join this lobby.", "NOT_MEMBER");
        requireCondition(!hostOnly || lobby.hostId === session.playerId, "Only host can do this!", "FORBIDDEN");
        return lobby;
    }
    function currentGame(payload, ownId) {
        const lobby = member(payload);
        const game = games.get(lobby.code);
        requireCondition(game, "Game has not started.");
        requireCondition(ownId === undefined || ownId === session.playerId, "You cannot act for another player!", "FORBIDDEN");
        requireCondition(game.currentTurn === session.playerId, "It's not your turn!", "FORBIDDEN");
        return { lobby, game };
    }
    function handle(event, action) {
        socket.on(event, (payload, acknowledge) => {
            try {
                requireCondition(session.socketId === socket.id, "Session replaced.");
                action(payload);
                if (typeof acknowledge === "function")
                    acknowledge({ ok: true });
            }
            catch (error) {
                const failure = error instanceof RoomFailure ? error : new RoomFailure("Invalid request.");
                if (event === "get-lobby-state" || event === "get-game-state") {
                    const code = payload && typeof payload === "object" ? payload.code : "";
                    socket.emit("room-error", { code, message: failure.message, reason: failure.reason });
                }
                else
                    socket.emit("error-message", failure.message);
                if (typeof acknowledge === "function")
                    acknowledge({ ok: false, error: failure.message });
            }
        });
    }
    handle("create-lobby", payload => {
        if (session.code && lobbies.has(session.code)) {
            sendState(socket, session.code);
            return;
        }
        const name = nameOf(payload);
        const code = generateCode();
        const id = session.playerId;
        lobbies.set(code, { code, hostId: id, players: [{ id, name, connected: true }], started: false,
            gameSettings: { initialBalance: 1500, firstPlayer: id, turnOrder: [id], quickButtons: [50, 100, 200] } });
        session.code = code;
        socket.join(code);
        publish(code);
    });
    handle("join-lobby", payload => {
        const input = object(payload);
        const code = codeOf(input.code);
        const name = nameOf(input.name);
        const lobby = lobbies.get(code);
        requireCondition(lobby, "Lobby not found!", "NOT_FOUND");
        requireCondition(!session.code || session.code === code, "You are already in another lobby.");
        if (session.code === code && lobby.players.some(player => player.id === session.playerId)) {
            sendState(socket, code);
            return;
        }
        requireCondition(!lobby.started, "Game has already started. New players cannot join.");
        requireCondition(lobby.players.length < 8, "Lobby is full (8 players).");
        lobby.players.push({ id: session.playerId, name, connected: true });
        lobby.gameSettings.turnOrder.push(session.playerId);
        session.code = code;
        socket.join(code);
        publish(code);
    });
    handle("leave-lobby", payload => {
        const lobby = member(object(payload));
        const timer = disconnectTimers.get(session.playerId);
        if (timer)
            clearTimeout(timer);
        disconnectTimers.delete(session.playerId);
        session.code = undefined;
        socket.leave(lobby.code);
        const player = lobby.players.find(player => player.id === session.playerId);
        player.connected = false;
        recoverDisconnected(lobby, player.id);
        if (!lobby.started) {
            lobby.players = lobby.players.filter(player => player.id !== session.playerId);
            lobby.gameSettings.turnOrder = lobby.gameSettings.turnOrder.filter(id => id !== session.playerId);
            if (lobby.gameSettings.firstPlayer === session.playerId)
                lobby.gameSettings.firstPlayer = lobby.hostId;
            if (!lobby.players.length) {
                lobbies.delete(lobby.code);
                return;
            }
            if (!lobby.players.some(player => player.id === lobby.hostId))
                lobby.hostId = lobby.players[0].id;
            if (!lobby.players.some(player => player.id === lobby.gameSettings.firstPlayer))
                lobby.gameSettings.firstPlayer = lobby.hostId;
        }
        publish(lobby.code);
    });
    handle("restore-session", () => { if (session.code)
        sendState(socket, session.code); });
    handle("get-lobby-state", payload => { const lobby = member(object(payload)); sendState(socket, lobby.code); });
    handle("get-game-state", payload => {
        const lobby = member(object(payload));
        requireCondition(games.has(lobby.code), "Game has not started.", "NOT_STARTED");
        sendState(socket, lobby.code);
    });
    handle("update-game-settings", payload => {
        const input = object(payload), lobby = member(input, true);
        requireCondition(!lobby.started, "Settings cannot change after the game starts.");
        lobby.gameSettings = settingsOf(input.gameSettings, lobby);
        publish(lobby.code);
    });
    handle("start-game", payload => {
        const lobby = member(object(payload), true);
        requireCondition(!lobby.started, "Game has already started.");
        requireCondition(lobby.players.filter(player => player.connected).length >= 2, "At least two connected players are required.");
        requireCondition(lobby.players.every(player => player.connected), "Wait for disconnected players to reconnect or remove them.");
        const settings = settingsOf(lobby.gameSettings, lobby);
        lobby.started = true;
        games.set(lobby.code, { code: lobby.code, currentTurn: settings.firstPlayer,
            balances: Object.fromEntries(lobby.players.map(player => [player.id, settings.initialBalance])), history: [], gameSettings: settings });
        publish(lobby.code);
    });
    handle("transfer-money", payload => {
        const input = object(payload), { lobby, game } = currentGame(input, input.from);
        requireCondition(input.from === session.playerId, "Invalid sender.");
        requireCondition(typeof input.to === "string" && input.to !== session.playerId && lobby.players.some(player => player.id === input.to), "Invalid target player.");
        requireCondition(validMoney(input.amount), "Amount must be a positive whole number.");
        requireCondition(game.balances[session.playerId] >= input.amount, "Insufficient balance!");
        requireCondition(game.balances[input.to] + input.amount <= MAX_MONEY, "Balance limit exceeded.");
        game.balances[session.playerId] -= input.amount;
        game.balances[input.to] += input.amount;
        game.history.push({ id: (0, crypto_1.randomUUID)(), action: "transfer", details: { from: session.playerId, to: input.to, amount: input.amount } });
        publish(lobby.code);
    });
    handle("bank-action", payload => {
        const input = object(payload), { lobby, game } = currentGame(input, input.playerId);
        requireCondition(input.playerId === session.playerId, "Invalid player.");
        requireCondition(validMoney(input.amount), "Amount must be a positive whole number.");
        requireCondition(input.action === "add" || input.action === "remove", "Invalid bank action.");
        const balance = game.balances[session.playerId] + (input.action === "add" ? input.amount : -input.amount);
        requireCondition(validMoney(balance, true), balance < 0 ? "Insufficient balance!" : "Balance limit exceeded.");
        game.balances[session.playerId] = balance;
        game.history.push({ id: (0, crypto_1.randomUUID)(), action: input.action === "add" ? "bank-add" : "bank-remove", details: { playerId: session.playerId, amount: input.amount } });
        publish(lobby.code);
    });
    handle("end-turn", payload => {
        const { lobby, game } = currentGame(object(payload));
        game.currentTurn = nextConnected(lobby, game.currentTurn);
        publish(lobby.code);
    });
    function undo(payload, specific) {
        const input = object(payload), lobby = member(input, true), game = games.get(lobby.code);
        requireCondition(game, "Game has not started.");
        const index = specific ? game.history.findIndex(transaction => transaction.id === input.transactionId) : game.history.length - 1;
        requireCondition(index >= 0, "Transaction not found!");
        const transaction = game.history[index];
        const balances = { ...game.balances };
        if (transaction.action === "transfer") {
            balances[transaction.details.from] += transaction.details.amount;
            balances[transaction.details.to] -= transaction.details.amount;
        }
        else {
            balances[transaction.details.playerId] += transaction.action === "bank-add" ? -transaction.details.amount : transaction.details.amount;
        }
        requireCondition(Object.values(balances).every(balance => validMoney(balance, true)), "Undo would create an invalid balance. Undo newer transactions first.");
        game.balances = balances;
        game.history.splice(index, 1);
        publish(lobby.code);
    }
    handle("undo-transaction", payload => undo(payload, false));
    handle("undo-specific-transaction", payload => undo(payload, true));
    handle("kick-player", payload => {
        const input = object(payload), lobby = member(input, true);
        requireCondition(!lobby.started, "Players cannot be removed after the game starts.");
        requireCondition(typeof input.playerId === "string" && input.playerId !== session.playerId, "Invalid player.");
        requireCondition(lobby.players.some(player => player.id === input.playerId), "Player not found.");
        for (const playerSession of sessions.values()) {
            if (playerSession.playerId !== input.playerId)
                continue;
            const target = playerSession.socketId ? io.sockets.sockets.get(playerSession.socketId) : undefined;
            target?.leave(lobby.code);
            target?.emit("kicked", { code: lobby.code });
            playerSession.code = undefined;
        }
        const timer = disconnectTimers.get(input.playerId);
        if (timer)
            clearTimeout(timer);
        disconnectTimers.delete(input.playerId);
        lobby.players = lobby.players.filter(player => player.id !== input.playerId);
        lobby.gameSettings.turnOrder = lobby.gameSettings.turnOrder.filter(id => id !== input.playerId);
        if (lobby.gameSettings.firstPlayer === input.playerId)
            lobby.gameSettings.firstPlayer = lobby.hostId;
        publish(lobby.code);
    });
    socket.on("disconnect", () => {
        if (session.socketId !== socket.id)
            return;
        session.socketId = undefined;
        const lobby = session.code ? lobbies.get(session.code) : undefined;
        const player = lobby?.players.find(player => player.id === session.playerId);
        if (!lobby || !player)
            return;
        player.connected = false;
        publish(lobby.code);
        const timer = setTimeout(() => {
            disconnectTimers.delete(session.playerId);
            recoverDisconnected(lobby, session.playerId);
        }, graceMs);
        timer.unref();
        disconnectTimers.set(session.playerId, timer);
    });
});
const port = Number(process.env.PORT || 3001);
httpServer.listen(port, "0.0.0.0", () => {
    const address = httpServer.address();
    console.log(`Socket.IO server listening on port ${typeof address === "object" && address ? address.port : port}`);
});

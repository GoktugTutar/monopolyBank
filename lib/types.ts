export interface Player {
  id: string;
  name: string;
  connected: boolean;
}

export interface GameSettings {
  initialBalance: number;
  firstPlayer: string;
  turnOrder: string[];
  quickButtons: [number, number, number];
}

export interface LobbyState {
  code: string;
  hostId: string;
  players: Player[];
  gameSettings: GameSettings;
  started: boolean;
}

export type Transaction = {
  id: string;
  action: "transfer";
  details: { from: string; to: string; amount: number };
} | {
  id: string;
  action: "bank-add" | "bank-remove";
  details: { playerId: string; amount: number };
};

export interface GameState {
  code: string;
  currentTurn: string;
  balances: Record<string, number>;
  history: Transaction[];
  gameSettings: GameSettings;
}

export interface RoomError {
  code: string;
  reason: string;
  message: string;
}

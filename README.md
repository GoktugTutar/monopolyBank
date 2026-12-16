# 🏦 Monopoly Bank

A digital banking system for Monopoly board game that allows players to manage transactions and track game progress through a web interface. Built with Next.js, Socket.IO, and TypeScript.

## 📋 Features

- **🎮 Multi-player Lobbies**: Create or join game lobbies with unique codes
- **💰 Digital Banking**: Track player balances and transactions in real-time
- **🔄 Turn Management**: Automated turn order system with customizable settings
- **📊 Transaction History**: Complete log of all game transactions
- **⚡ Quick Transfer Buttons**: Pre-configured amounts for fast transactions
- **📱 Responsive Design**: Works seamlessly on desktop and mobile devices
- **🔴 Real-time Updates**: Live synchronization across all connected players using WebSocket

## 🛠️ Tech Stack

- **Frontend**: Next.js 14, React 18, TypeScript
- **Backend**: Express.js, Socket.IO
- **Styling**: Tailwind CSS
- **Real-time Communication**: Socket.IO
- **Build Tools**: TypeScript, ESLint

## 🚀 Getting Started

### Prerequisites

- Node.js (v18 or higher)
- npm or yarn package manager

### Installation

1. **Clone the repository**
   ```bash
   git clone https://github.com/0ffG/monopolyBank.git
   cd monopoly_bank
   ```

2. **Install dependencies**
   ```bash
   npm install
   # or
   yarn install
   ```

### Running the Application

You need to run both the frontend and backend servers:

1. **Start the Socket.IO server** (in one terminal):
   ```bash
   npm run server
   ```
   This will:
   - Compile TypeScript files
   - Start the Express server with Socket.IO on port 3001

2. **Start the Next.js frontend** (in another terminal):
   ```bash
   npm run dev
   ```
   This will start the Next.js development server on `http://localhost:3000`

3. **Access the application**
   - Open your browser and navigate to `http://localhost:3000`
   - The application will be accessible on your local network at `http://[your-ip]:3000`

### Available Scripts

- `npm run dev` - Start Next.js development server
- `npm run build` - Build the application for production
- `npm run start` - Start the production server
- `npm run server` - Compile and start the Socket.IO server
- `npm run lint` - Run ESLint for code quality

## 🎯 How to Play

### Creating a Game

1. **Enter your name** on the home page
2. **Click "Create Lobby"** to generate a unique game code
3. **Share the code** with other players
4. **Configure game settings**:
   - Initial balance for each player
   - Turn order
   - Quick transfer button amounts
5. **Start the game** once all players have joined

### Joining a Game

1. **Enter your name** on the home page
2. **Enter the lobby code** provided by the host
3. **Click "Join Lobby"** to join the game
4. **Wait for the host** to start the game

### During Gameplay

- **View balances** of all players in real-time
- **Make transactions** using the transfer interface
- **Use quick buttons** for common transaction amounts
- **Follow turn order** as managed by the system
- **Check transaction history** to review past moves

## 🏗️ Project Structure

```
monopoly_bank/
├── app/                    # Next.js App Router
│   ├── page.tsx           # Home page with lobby creation/joining
│   ├── layout.tsx         # Root layout
│   ├── game/[code]/       # Dynamic game pages
│   └── lobby/[code]/      # Dynamic lobby pages
├── components/            # React components
│   ├── LobbyClient.tsx    # Main lobby interface
│   ├── Lobby.tsx          # Lobby management
│   ├── GameControls.tsx   # Game control interface
│   ├── PlayerList.tsx     # Player list display
│   └── TransactionHistory.tsx # Transaction log
├── lib/                   # Utility libraries
│   └── socket.ts          # Socket.IO client configuration
├── socket-server.ts       # Express + Socket.IO server
└── public/               # Static assets
```

## 🔧 Configuration

### Socket.IO Connection

The browser connects to the same hostname as the page, on port 3001. No fixed LAN IP is required. For a separate backend or HTTPS deployment, set `NEXT_PUBLIC_SOCKET_URL` in `.env.local` before starting/building Next.js (see `.env.example`). An HTTPS frontend needs an HTTPS Socket.IO endpoint.

By default, the backend accepts frontend origins on port 3000 from localhost and private IPv4 addresses. Set `FRONTEND_PORT` for another frontend port, or `CORS_ORIGINS` to a comma-separated list of exact allowed origins for deployment. The backend reads these settings from its process environment, for example:

```bash
CORS_ORIGINS=https://game.example.com PORT=3001 npm run server
```

Player sessions use a server-issued token stored in the tab's `sessionStorage`. Refreshing or reconnecting restores the player's ID, balance and room. Separate tabs can be used as separate players. After a 10-second disconnect grace period, the host role and active turn move to a connected player. Disconnected players remain in game history and can reconnect. All game/session data is still held in server memory and is lost when the backend restarts.

At least two connected players are required to start; lobbies allow up to eight players. New players cannot join after the game starts. The host can remove players before starting. Use the leave button to exit a lobby/game and create another game. Leaving a started game is final for that session; the player remains in transaction history.

### Integration Tests

```bash
npm test
```

The tests compile the Socket.IO server and start an isolated instance on an available port. They exercise lobbies, permissions, money validation, history, reconnection, disconnect recovery and room removal.

### Game Settings

Default game settings can be modified in the lobby before starting:
- **Initial Balance**: Starting money for each player
- **Turn Order**: Custom sequence of player turns
- **Quick Buttons**: Three preset amounts for fast transfers

## ☁️ Production Deployment

See [DEPLOYMENT.md](DEPLOYMENT.md). This repository needs both the Next.js frontend and the standalone Socket.IO backend. A Vercel redeploy alone does not run `npm run server`. The included `render.yaml` defines a Free backend service; set its actual HTTPS URL as Vercel's `NEXT_PUBLIC_SOCKET_URL` before rebuilding.

## 🌐 Network Play

The application supports local network play:
1. **Find your local IP address**:
   - macOS/Linux: `ifconfig | grep inet`
   - Windows: `ipconfig`
2. **Start both servers**; the default connection and CORS settings support private local-network IPv4 addresses
3. **Share the network URL** `http://[your-ip]:3000` with other players

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add some amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## 📝 License

This project is open source and available under the [MIT License](LICENSE).

## 🐛 Troubleshooting

### Common Issues

1. **Socket connection failed**
   - Ensure the server is running (`npm run server`)
   - Check that port 3001 is not blocked by firewall

2. **Players can't join lobby**
   - Verify the lobby code is correct and the game has not already started
   - Check network connectivity
   - Ensure CORS settings include the client's IP

3. **Game state not syncing**
   - Refresh the page in the same tab to restore your session; wait for reconnection if the network dropped
   - Check browser console for Socket.IO errors

### Port Configuration

- **Frontend**: Port 3000 (Next.js)
- **Backend**: Port 3001 (Socket.IO server)

To change ports, update:
- `package.json` scripts for Next.js port
- `PORT` environment variable for the backend port
- `NEXT_PUBLIC_SOCKET_URL` for the browser connection when the backend is not on port 3001
- `FRONTEND_PORT` or `CORS_ORIGINS` for backend origin validation

---

**Happy Gaming! 🎲🏠💰**

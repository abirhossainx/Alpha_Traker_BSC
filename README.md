# Alpha Tracker BSC

A real-time Binance Smart Chain (BSC) Token Transfer Tracking Bot for Telegram. This bot monitors the blockchain via WebSockets and sends instant Telegram notifications when specific token transfers occur.

## Features

- 👥 **Multi-User Support**: Any Telegram user can interact with the bot. Each user has independent tracking state.
- 📡 **Dual RPC Connection**: Connects to two BSC WebSocket endpoints simultaneously for high reliability and deduplicates incoming events.
- 🔄 **Auto-Reconnect**: Automatically reconnects to WebSockets with exponential backoff if a connection drops.
- 🐋 **Wallet Tracking (`/track`)**: Monitor incoming BEP-20 token transfers to a specific wallet.
- 📊 **Contract Tracking (`/tracktoken`)**: Monitor all transfers (in and out) of a specific BEP-20 token contract.
- 🎯 **Targeted Tracking (`/watch`)**: Monitor a specific token's transfers to or from a specific target address.
- 💵 **Price Fetching**: Automatically fetches token prices and calculates USD values for transfers.
- ⚙️ **Custom Minimum Value (`/setmin`)**: Set a custom minimum USD value threshold for wallet tracking alerts (per user).

## Prerequisites

- Node.js (v18+)
- A Telegram Bot Token (from [@BotFather](https://t.me/BotFather))
- Free or Paid BSC WebSocket RPC endpoints (e.g., QuickNode, GetBlock, NodeReal, or public nodes)

## Setup

1. **Clone the repository or download the source code.**
2. **Install dependencies:**
   ```bash
   npm install
   ```
3. **Configure Environment Variables:**
   Copy `.env.example` to `.env` and fill in your details.
   ```bash
   cp .env.example .env
   ```
   **Required `.env` variables:**
   - `TELEGRAM_BOT_TOKEN`: Your bot token from BotFather.
   
   **Optional `.env` variables:**
   - `TELEGRAM_CHAT_ID`: Admin chat ID for startup/shutdown messages.
   - `BSC_WSS_URL_1`: Primary BSC WebSocket endpoint.
   - `BSC_WSS_URL_2`: Secondary BSC WebSocket endpoint (for redundancy).
   - `BSC_RPC_URL`: BSC HTTP RPC endpoint (for contract reads).
   - `MIN_USD_VALUE`: Default minimum USD value for alerts (default: 100000).

## Usage

Start the bot:
```bash
npm start
```
*Or run directly via Node.js:*
```bash
node src/index.js
```

### Telegram Commands

Send these commands to your bot on Telegram:

- `/start` — View the help menu and welcome message.
- `/track <wallet_address>` — Start monitoring incoming tokens to a specific wallet.
- `/untrack` — Stop wallet tracking.
- `/tracktoken <contract_address>` — Start monitoring all transfers of a specific token.
- `/stoptoken [contract_address]` — Stop tracking a specific token, or all tokens if no address is provided.
- `/watch <contract> <target_address>` — Start monitoring a specific token's transfers to/from a specific target address.
- `/unwatch [contract target_address]` — Stop targeted tracking.
- `/setmin <usd_amount>` — Set the minimum USD value for wallet transfer alerts.
- `/status` — View your current active trackers.

## Architecture

- **`src/index.js`**: Application entry point, initializes the bot and blockchain connection.
- **`src/bot.js`**: Telegram bot interface, command handlers, and per-user state mapping.
- **`src/blockchain.js`**: Core blockchain logic, WebSocket management, dual RPC deduplication, and per-user state storage.
- **`src/notification.js`**: Message formatting templates for Telegram alerts.
- **`src/price.js`**: Token price fetching and caching logic.
- **`src/config.js`**: Environment variable validation and configuration loader.

## License

ISC License

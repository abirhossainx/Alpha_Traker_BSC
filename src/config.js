require('dotenv').config();

const config = {
  // Telegram
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN,
  telegramChatId: process.env.TELEGRAM_CHAT_ID || null,  // Optional: admin chat for startup/shutdown messages

  // BSC WebSocket endpoints (dual RPC)
  // 💡 Free public WSS endpoints drop connections frequently.
  //    For stable connections, use a paid RPC like QuickNode, GetBlock, or NodeReal.
  bscWssUrl1: process.env.BSC_WSS_URL_1 || 'wss://bsc-rpc.publicnode.com',
  bscWssUrl2: process.env.BSC_WSS_URL_2 || 'wss://bsc.drpc.org',

  // BSC HTTP RPC (fallback for contract reads)
  bscRpcUrl: process.env.BSC_RPC_URL || 'https://bsc-dataseed1.binance.org',

  // Minimum USD value for wallet tracking alerts
  minUsdValue: parseFloat(process.env.MIN_USD_VALUE) || 100000,

  // Transfer event signature (ERC-20 / BEP-20 standard)
  transferEventTopic: '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',

  // Known stablecoin addresses on BSC (for direct price mapping)
  stablecoins: {
    '0x55d398326f99059ff775485246999027b3197955': { symbol: 'USDT', price: 1 },
    '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d': { symbol: 'USDC', price: 1 },
    '0xe9e7cea3dedca5984780bafc599bd69add087d56': { symbol: 'BUSD', price: 1 },
    '0x1af3f329e8be154074d8769d1ffa4ee058b1dbc3': { symbol: 'DAI', price: 1 },
  },

  // Price cache duration (ms)
  priceCacheDuration: 5 * 60 * 1000, // 5 minutes

  // Reconnect settings
  reconnectDelay: 5000,          // Initial reconnect delay (ms)
  maxReconnectDelay: 300000,     // Max reconnect delay: 5 minutes
  pingInterval: 25000,           // Keepalive ping interval (ms)


};

// Validate required config
function validate() {
  const required = ['telegramBotToken'];
  const missing = required.filter((key) => !config[key]);
  if (missing.length > 0) {
    console.error(`❌ Missing required config: ${missing.join(', ')}`);
    console.error('📝 Copy .env.example to .env and fill in the values.');
    process.exit(1);
  }
}

validate();

module.exports = config;

const { ethers } = require('ethers');
const config = require('./config');
const { getTokenValueInUSD } = require('./price');

// Minimal BEP-20 ABI for reading token metadata
const ERC20_ABI = [
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
];

// In-memory token metadata cache: { address: { name, symbol, decimals } }
const tokenMetaCache = new Map();

// ─── Global State (shared across all users) ────────────────────────
let providerEntries = [];       // { provider, name, wssUrl, connected, reconnectAttempts, pingInterval, isReconnecting }
let onNotification = null;      // Callback: (chatId, type, data) => void
let httpProvider = null;        // HTTP provider for contract reads
let isShuttingDown = false;     // Prevent reconnects during shutdown

// ─── Per-User State ────────────────────────────────────────────────
// chatId → { trackedWallet, walletSubs, contractSubs, targetedSubs, minUsdValue }
const userStates = new Map();

/**
 * Get or create a user state object
 */
function getUserState(chatId) {
  const id = String(chatId);
  if (!userStates.has(id)) {
    userStates.set(id, {
      chatId: id,
      trackedWallet: null,
      walletSubs: [],
      contractSubs: new Map(),    // contract_address → { meta }
      targetedSubs: new Map(),    // "contract-target" → { meta, contractAddress, targetAddress }
      minUsdValue: config.minUsdValue,
    });
  }
  return userStates.get(id);
}

/**
 * Deduplicate: track recently seen tx hashes to avoid double notifications
 * from dual RPC connections. Now includes chatId in key for per-user dedup.
 */
const recentTxHashes = new Map(); // key → timestamp
const DEDUP_WINDOW = 60000; // 60 seconds

function isDuplicate(txHash, tokenAddress, eventType, chatId) {
  const key = `${chatId}-${txHash}-${tokenAddress}-${eventType}`;
  const now = Date.now();

  // Cleanup old entries
  for (const [k, t] of recentTxHashes) {
    if (now - t > DEDUP_WINDOW) recentTxHashes.delete(k);
  }

  if (recentTxHashes.has(key)) return true;
  recentTxHashes.set(key, now);
  return false;
}

/**
 * Get HTTP provider for contract reads
 */
function getHttpProvider() {
  if (!httpProvider) {
    httpProvider = new ethers.JsonRpcProvider(config.bscRpcUrl);
  }
  return httpProvider;
}

/**
 * Fetch token metadata (name, symbol, decimals) with caching
 */
async function getTokenMeta(tokenAddress) {
  const addr = tokenAddress.toLowerCase();
  if (tokenMetaCache.has(addr)) {
    return tokenMetaCache.get(addr);
  }

  try {
    const provider = getHttpProvider();
    const contract = new ethers.Contract(addr, ERC20_ABI, provider);
    const [name, symbol, decimals] = await Promise.all([
      contract.name().catch(() => 'Unknown'),
      contract.symbol().catch(() => '???'),
      contract.decimals().catch(() => 18),
    ]);

    const meta = { name, symbol, decimals: Number(decimals) };
    tokenMetaCache.set(addr, meta);
    return meta;
  } catch (err) {
    console.error(`[TokenMeta] Failed for ${addr}: ${err.message}`);
    const fallback = { name: 'Unknown', symbol: '???', decimals: 18 };
    tokenMetaCache.set(addr, fallback);
    return fallback;
  }
}

/**
 * Calculate reconnect delay with exponential backoff
 * Starts at 5s, doubles each attempt, max 5 minutes
 */
function getReconnectDelay(attempts) {
  const base = config.reconnectDelay || 5000;
  const delay = Math.min(base * Math.pow(2, attempts), 5 * 60 * 1000);
  // Add some jitter (±20%) to prevent thundering herd
  const jitter = delay * 0.2 * (Math.random() - 0.5);
  return Math.floor(delay + jitter);
}

/**
 * Start a periodic ping to keep the WebSocket alive
 */
function startPingInterval(entry) {
  // Clear any existing ping interval
  if (entry.pingInterval) {
    clearInterval(entry.pingInterval);
    entry.pingInterval = null;
  }

  // Send a lightweight RPC call every 25 seconds to keep connection alive
  entry.pingInterval = setInterval(async () => {
    if (!entry.provider || !entry.connected) return;
    try {
      await entry.provider.getBlockNumber();
    } catch (err) {
      console.warn(`[${entry.name}] Ping failed: ${err.message}`);
      // If ping fails, the connection is likely dead — trigger reconnect
      entry.connected = false;
      handleDisconnect(entry);
    }
  }, 25000);
}

/**
 * Stop ping interval for an entry
 */
function stopPingInterval(entry) {
  if (entry.pingInterval) {
    clearInterval(entry.pingInterval);
    entry.pingInterval = null;
  }
}

/**
 * Create a WebSocket provider with proper ethers v6 event handling
 */
function createWsProvider(wssUrl, name) {
  return new Promise((resolve) => {
    try {
      console.log(`[${name}] Connecting to ${wssUrl}...`);

      const wsProvider = new ethers.WebSocketProvider(wssUrl);

      const entry = {
        provider: wsProvider,
        name,
        wssUrl,
        connected: false,
        reconnectAttempts: 0,
        pingInterval: null,
        isReconnecting: false,
      };

      // ethers v6: Use the underlying WebSocket from the provider
      const attachWsHandlers = (ws) => {
        ws.addEventListener('open', () => {
          entry.connected = true;
          entry.reconnectAttempts = 0;
          console.log(`[${name}] ✅ WebSocket open`);
        });

        ws.addEventListener('error', (event) => {
          console.error(`[${name}] WebSocket error event`);
          entry.connected = false;
        });

        ws.addEventListener('close', (event) => {
          const reason = event.reason || 'unknown';
          console.log(`[${name}] ⚠️ WebSocket closed (code: ${event.code}, reason: ${reason})`);
          entry.connected = false;
          stopPingInterval(entry);
          handleDisconnect(entry);
        });
      };

      const tryAttach = () => {
        const ws = wsProvider.websocket || wsProvider._websocket;

        if (ws) {
          attachWsHandlers(ws);
        } else {
          console.log(`[${name}] Using provider-level error handling (no raw WS access)`);
        }
      };

      // ethers v6: provider emits 'error' events
      wsProvider.on('error', (err) => {
        console.error(`[${name}] Provider error: ${err.message || err}`);
        entry.connected = false;
      });

      // Wait for the provider to be ready, then mark connected
      const checkReady = async () => {
        try {
          await wsProvider.getBlockNumber();
          entry.connected = true;
          entry.reconnectAttempts = 0;
          console.log(`[${name}] ✅ Connected and verified`);

          tryAttach();
          startPingInterval(entry);

          resolve(entry);
        } catch (err) {
          console.error(`[${name}] Connection verification failed: ${err.message}`);
          entry.connected = false;
          tryAttach();
          resolve(entry);
        }
      };

      // Give the WS a moment to establish, then verify
      setTimeout(checkReady, 3000);

    } catch (err) {
      console.error(`[${name}] Failed to create provider: ${err.message}`);
      resolve(null);
    }
  });
}

/**
 * Handle disconnect: reconnect with exponential backoff
 */
function handleDisconnect(entry) {
  if (isShuttingDown) return;
  if (entry.isReconnecting) {
    console.log(`[${entry.name}] Reconnection already in progress, skipping...`);
    return;
  }

  entry.isReconnecting = true;
  const delay = getReconnectDelay(entry.reconnectAttempts);
  entry.reconnectAttempts++;

  console.log(`[${entry.name}] 🔄 Reconnecting in ${(delay / 1000).toFixed(1)}s (attempt #${entry.reconnectAttempts})...`);

  setTimeout(() => reconnectProvider(entry), delay);
}

/**
 * Reconnect a provider and resubscribe all users
 */
async function reconnectProvider(entry) {
  if (isShuttingDown) return;

  console.log(`[${entry.name}] Attempting reconnection...`);

  // Destroy old provider
  try {
    entry.provider.removeAllListeners();
    await entry.provider.destroy().catch(() => { });
  } catch (e) {
    // ignore cleanup errors
  }

  // Remove from active entries
  providerEntries = providerEntries.filter((e) => e.name !== entry.name);

  // Create new provider
  const newEntry = await createWsProvider(entry.wssUrl, entry.name);
  if (newEntry) {
    // Carry over reconnect attempt count (reset happens on successful connection)
    if (!newEntry.connected) {
      newEntry.reconnectAttempts = entry.reconnectAttempts;
    }
    newEntry.isReconnecting = false;
    providerEntries.push(newEntry);

    // Resubscribe ALL users' subscriptions on this new provider
    resubscribeAllOnProvider(newEntry.provider);

    if (newEntry.connected) {
      console.log(`[${entry.name}] ✅ Reconnected successfully!`);
    } else {
      // Schedule another reconnect
      handleDisconnect(newEntry);
    }
  } else {
    // Failed to create provider at all, try again
    entry.isReconnecting = false;
    handleDisconnect(entry);
  }
}

/**
 * Process a Transfer event log
 */
async function processTransferLog(log, eventType, chatId, targetAddress) {
  try {
    const tokenAddress = log.address.toLowerCase();
    const from = '0x' + log.topics[1].slice(26).toLowerCase();
    const to = '0x' + log.topics[2].slice(26).toLowerCase();
    const rawAmount = BigInt(log.data);
    const txHash = log.transactionHash;

    // Deduplicate (from dual RPC) — per user
    if (isDuplicate(txHash, tokenAddress, eventType, chatId)) {
      return;
    }

    // Get user state for minUsdValue check
    const userState = getUserState(chatId);

    // Get token metadata
    const meta = await getTokenMeta(tokenAddress);

    // Get USD value
    const { usdValue, price, humanAmount } = await getTokenValueInUSD(
      tokenAddress,
      rawAmount,
      meta.decimals
    );

    const transferData = {
      tokenAddress,
      tokenName: meta.name,
      tokenSymbol: meta.symbol,
      amount: humanAmount,
      usdValue,
      price,
      from,
      to,
      txHash,
      timestamp: Date.now(),
      ...(targetAddress ? { targetAddress } : {}),
    };

    if (eventType === 'wallet') {
      // Only notify if USD value >= user's minUsdValue
      if (usdValue !== null && usdValue >= userState.minUsdValue) {
        console.log(`[Wallet][${chatId}] 🐋 Whale alert! ${meta.symbol} worth $${usdValue.toFixed(2)} to ${to}`);
        onNotification?.(chatId, 'wallet', transferData);
      } else if (usdValue !== null && usdValue < userState.minUsdValue) {
        console.log(`[Wallet][${chatId}] Skipped ${meta.symbol} transfer — $${usdValue.toFixed(2)} < $${userState.minUsdValue}`);
      } else {
        console.log(`[Wallet][${chatId}] ${meta.symbol} transfer — price unavailable, skipping`);
      }
    } else if (eventType === 'contract') {
      // Contract tracking: notify ALL transfers
      console.log(`[Contract][${chatId}] Transfer: ${humanAmount} ${meta.symbol} from ${from} to ${to}`);
      onNotification?.(chatId, 'contract', transferData);
    } else if (eventType === 'targeted') {
      // Targeted tracking: token sent to/from specific address
      const direction = to === targetAddress ? 'IN' : 'OUT';
      console.log(`[Targeted][${chatId}] 🎯 ${direction} — ${humanAmount} ${meta.symbol} | ${from} → ${to}`);
      onNotification?.(chatId, 'targeted', transferData);
    }
  } catch (err) {
    console.error(`[ProcessLog] Error: ${err.message}`);
  }
}

/**
 * Subscribe to wallet incoming Transfer events on a single provider (per user)
 */
function subscribeWalletOnProvider(provider, walletAddress, chatId) {
  if (!provider) return null;

  const paddedAddr = '0x' + walletAddress.slice(2).toLowerCase().padStart(64, '0');

  const filter = {
    topics: [
      config.transferEventTopic,  // Transfer event signature
      null,                        // from: any
      paddedAddr,                  // to: tracked wallet (incoming only)
    ],
  };

  try {
    provider.on(filter, (log) => processTransferLog(log, 'wallet', chatId));
    const providerName = provider._name || 'unknown';
    console.log(`[${providerName}] 📡 Wallet tracking active for ${walletAddress} (user: ${chatId})`);
    return filter;
  } catch (err) {
    console.error(`Wallet subscription failed: ${err.message}`);
    return null;
  }
}

/**
 * Subscribe to all transfers of a specific token contract on a single provider (per user)
 */
function subscribeContractOnProvider(provider, contractAddress, chatId) {
  if (!provider) return null;

  const filter = {
    address: contractAddress.toLowerCase(),
    topics: [config.transferEventTopic],
  };

  try {
    provider.on(filter, (log) => processTransferLog(log, 'contract', chatId));
    const providerName = provider._name || 'unknown';
    console.log(`[${providerName}] 📊 Contract tracking active for ${contractAddress} (user: ${chatId})`);
    return filter;
  } catch (err) {
    console.error(`Contract subscription failed: ${err.message}`);
    return null;
  }
}

/**
 * Subscribe to targeted tracking: specific token ↔ specific address on a single provider (per user)
 * Monitors BOTH incoming (to target) and outgoing (from target) transfers
 */
function subscribeTargetedOnProvider(provider, contractAddress, targetAddress, chatId) {
  if (!provider) return null;

  const addr = contractAddress.toLowerCase();
  const target = targetAddress.toLowerCase();
  const paddedTarget = '0x' + target.slice(2).padStart(64, '0');
  const filters = [];

  // Filter 1: Incoming — token sent TO target address
  const filterIn = {
    address: addr,
    topics: [
      config.transferEventTopic,
      null,            // from: any
      paddedTarget,    // to: target
    ],
  };

  // Filter 2: Outgoing — token sent FROM target address
  const filterOut = {
    address: addr,
    topics: [
      config.transferEventTopic,
      paddedTarget,    // from: target
      null,            // to: any
    ],
  };

  try {
    provider.on(filterIn, (log) => processTransferLog(log, 'targeted', chatId, target));
    provider.on(filterOut, (log) => processTransferLog(log, 'targeted', chatId, target));
    const providerName = provider._name || 'unknown';
    console.log(`[${providerName}] 🎯 Targeted tracking active (IN+OUT): ${addr} ↔ ${target} (user: ${chatId})`);
    filters.push(filterIn, filterOut);
    return filters;
  } catch (err) {
    console.error(`Targeted subscription failed: ${err.message}`);
    return null;
  }
}

/**
 * Resubscribe a single user's subscriptions on a specific provider
 */
function resubscribeUserOnProvider(provider, userState) {
  const chatId = userState.chatId;

  // Wallet tracking
  if (userState.trackedWallet) {
    subscribeWalletOnProvider(provider, userState.trackedWallet, chatId);
  }

  // Contract tracking
  for (const [contractAddr] of userState.contractSubs) {
    subscribeContractOnProvider(provider, contractAddr, chatId);
  }

  // Targeted tracking
  for (const [, data] of userState.targetedSubs) {
    subscribeTargetedOnProvider(provider, data.contractAddress, data.targetAddress, chatId);
  }
}

/**
 * Resubscribe ALL users on a specific provider (used after reconnect)
 */
function resubscribeAllOnProvider(provider) {
  for (const [, userState] of userStates) {
    resubscribeUserOnProvider(provider, userState);
  }
}

/**
 * Resubscribe ALL users on ALL providers (used after stop operations)
 */
function resubscribeAll() {
  for (const entry of providerEntries) {
    entry.provider.removeAllListeners();
  }

  for (const entry of providerEntries) {
    for (const [, userState] of userStates) {
      resubscribeUserOnProvider(entry.provider, userState);
    }
  }
}

// ============ Public API ============

/**
 * Initialize blockchain connections (dual RPC)
 */
async function initialize(notificationCallback) {
  onNotification = notificationCallback;
  isShuttingDown = false;

  const results = await Promise.all([
    createWsProvider(config.bscWssUrl1, 'RPC-1'),
    createWsProvider(config.bscWssUrl2, 'RPC-2'),
  ]);

  for (const entry of results) {
    if (entry) providerEntries.push(entry);
  }

  const connectedCount = providerEntries.filter((e) => e.connected).length;

  if (connectedCount === 0) {
    console.error('❌ Failed to connect to any BSC WebSocket endpoint!');
    console.error('Please check your WSS URLs in .env');
    console.error('💡 Tip: Free public WSS endpoints are unreliable. Consider using:');
    console.error('   - https://www.quicknode.com (free tier available)');
    console.error('   - https://getblock.io (free tier available)');
    console.error('   - https://nodereal.io (free tier available)');
  } else {
    console.log(`✅ Connected to ${connectedCount}/${providerEntries.length} BSC WebSocket endpoint(s)`);
  }
}

/**
 * Start tracking a wallet address (incoming BEP-20 transfers) for a specific user
 */
function startWalletTracking(chatId, walletAddress) {
  const state = getUserState(chatId);

  // Stop existing tracking first
  stopWalletTracking(chatId);

  state.trackedWallet = walletAddress.toLowerCase();
  state.walletSubs = [];

  for (const entry of providerEntries) {
    if (entry.connected) {
      const sub = subscribeWalletOnProvider(entry.provider, state.trackedWallet, chatId);
      if (sub) state.walletSubs.push(sub);
    }
  }

  console.log(`✅ [${chatId}] Wallet tracking started for ${state.trackedWallet}`);
  return state.walletSubs.length > 0;
}

/**
 * Stop wallet tracking for a specific user
 */
function stopWalletTracking(chatId) {
  const state = getUserState(chatId);
  if (!state.trackedWallet) return;

  state.trackedWallet = null;
  state.walletSubs = [];

  // Resubscribe everything (removes old listeners, re-adds active ones)
  resubscribeAll();

  console.log(`🛑 [${chatId}] Wallet tracking stopped`);
}

/**
 * Start tracking a token contract (all transfers) for a specific user
 */
async function startContractTracking(chatId, contractAddress) {
  const state = getUserState(chatId);
  const addr = contractAddress.toLowerCase();

  if (state.contractSubs.has(addr)) {
    return { alreadyTracking: true };
  }

  // Get token metadata first
  const meta = await getTokenMeta(addr);

  for (const entry of providerEntries) {
    if (entry.connected) {
      subscribeContractOnProvider(entry.provider, addr, chatId);
    }
  }

  state.contractSubs.set(addr, { meta });
  console.log(`✅ [${chatId}] Contract tracking started for ${meta.symbol} (${addr})`);
  return { alreadyTracking: false, meta };
}

/**
 * Stop tracking a specific contract or all contracts for a specific user
 */
function stopContractTracking(chatId, contractAddress) {
  const state = getUserState(chatId);

  if (contractAddress) {
    const addr = contractAddress.toLowerCase();
    state.contractSubs.delete(addr);
  } else {
    state.contractSubs.clear();
  }

  // Resubscribe everything
  resubscribeAll();

  console.log(contractAddress
    ? `🛑 [${chatId}] Contract tracking stopped for ${contractAddress}`
    : `🛑 [${chatId}] All contract tracking stopped`
  );
}

/**
 * Start targeted tracking for a specific user
 */
async function startTargetedTracking(chatId, contractAddress, targetAddress) {
  const state = getUserState(chatId);
  const contract = contractAddress.toLowerCase();
  const target = targetAddress.toLowerCase();
  const key = `${contract}-${target}`;

  if (state.targetedSubs.has(key)) {
    return { alreadyTracking: true };
  }

  // Get token metadata first
  const meta = await getTokenMeta(contract);

  for (const entry of providerEntries) {
    if (entry.connected) {
      subscribeTargetedOnProvider(entry.provider, contract, target, chatId);
    }
  }

  state.targetedSubs.set(key, { meta, contractAddress: contract, targetAddress: target });
  console.log(`✅ [${chatId}] Targeted tracking started: ${meta.symbol} (${contract}) ↔ ${target}`);
  return { alreadyTracking: false, meta };
}

/**
 * Stop targeted tracking for a specific user
 */
function stopTargetedTracking(chatId, contractAddress, targetAddress) {
  const state = getUserState(chatId);

  if (contractAddress && targetAddress) {
    const key = `${contractAddress.toLowerCase()}-${targetAddress.toLowerCase()}`;
    state.targetedSubs.delete(key);
  } else {
    state.targetedSubs.clear();
  }

  // Resubscribe everything
  resubscribeAll();

  if (contractAddress && targetAddress) {
    console.log(`🛑 [${chatId}] Targeted tracking stopped: ${contractAddress} → ${targetAddress}`);
  } else {
    console.log(`🛑 [${chatId}] All targeted tracking stopped`);
  }
}

/**
 * Get current tracking status for a specific user
 */
function getStatus(chatId) {
  const state = getUserState(chatId);

  const trackedContracts = [];
  for (const [addr, data] of state.contractSubs) {
    trackedContracts.push({
      address: addr,
      symbol: data.meta?.symbol || 'Unknown',
      name: data.meta?.name || 'Unknown',
    });
  }

  const trackedTargets = [];
  for (const [, data] of state.targetedSubs) {
    trackedTargets.push({
      contractAddress: data.contractAddress,
      targetAddress: data.targetAddress,
      symbol: data.meta?.symbol || 'Unknown',
      name: data.meta?.name || 'Unknown',
    });
  }

  return {
    walletAddress: state.trackedWallet,
    trackedContracts,
    trackedTargets,
    minUsdValue: state.minUsdValue,
    connections: providerEntries.map((e) => ({
      name: e.name,
      connected: e.connected,
      reconnectAttempts: e.reconnectAttempts,
    })),
  };
}

/**
 * Get global connection status (no user needed)
 */
function getConnectionStatus() {
  return providerEntries.map((e) => ({
    name: e.name,
    connected: e.connected,
    reconnectAttempts: e.reconnectAttempts,
  }));
}

/**
 * Update minimum USD value for a specific user
 */
function setMinUsdValue(chatId, value) {
  const state = getUserState(chatId);
  state.minUsdValue = value;
}

/**
 * Shutdown all connections
 */
async function shutdown() {
  console.log('🔌 Shutting down blockchain connections...');
  isShuttingDown = true;

  for (const entry of providerEntries) {
    try {
      stopPingInterval(entry);
      entry.provider.removeAllListeners();
      await entry.provider.destroy();
    } catch (err) {
      // ignore
    }
  }
  providerEntries = [];
}

module.exports = {
  initialize,
  startWalletTracking,
  stopWalletTracking,
  startContractTracking,
  stopContractTracking,
  startTargetedTracking,
  stopTargetedTracking,
  getStatus,
  getConnectionStatus,
  setMinUsdValue,
  getTokenMeta,
  shutdown,
};

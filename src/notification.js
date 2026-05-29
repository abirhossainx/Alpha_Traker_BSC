/**
 * Format Telegram notification messages (HTML parse mode)
 */

/**
 * Shorten an address for display: 0x1234...abcd
 */
function shortAddr(address) {
  if (!address || address.length < 12) return address;
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

/**
 * Format a number with commas: 1234567.89 → 1,234,567.89
 */
function formatNumber(num, maxDecimals = 2) {
  if (num === null || num === undefined) return 'N/A';
  return Number(num).toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  });
}

/**
 * Wallet Tracking — Whale Alert notification
 */
function formatWalletAlert({ tokenName, tokenSymbol, amount, usdValue, price, from, to, txHash, timestamp }) {
  const time = timestamp ? new Date(timestamp).toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }) : new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' });
  const bscscanTx = `https://bscscan.com/tx/${txHash}`;
  const bscscanFrom = `https://bscscan.com/address/${from}`;

  const usdDisplay = usdValue !== null
    ? `💵 <b>Value:</b> ~$${formatNumber(usdValue)}`
    : `💵 <b>Value:</b> ⚠️ Price unavailable`;

  const priceDisplay = price !== null
    ? `📈 <b>Price:</b> $${formatNumber(price, 6)}`
    : '';

  return `🐋 <b>𝗪𝗵𝗮𝗹𝗲 𝗔𝗹𝗲𝗿𝘁 — 𝗜𝗻𝗰𝗼𝗺𝗶𝗻𝗴 𝗧𝗼𝗸𝗲𝗻</b>
━━━━━━━━━━━━━━━━━━━
💰 <b>Token:</b> ${tokenSymbol} (${tokenName})
📦 <b>Amount:</b> ${formatNumber(amount)} ${tokenSymbol}
${usdDisplay}
${priceDisplay}

📤 <b>From:</b> <a href="${bscscanFrom}">${shortAddr(from)}</a>
📥 <b>To:</b> ${shortAddr(to)} (Your Wallet)

🔗 <b>Tx:</b> <a href="${bscscanTx}">View on BscScan</a>
⏰ <b>Time:</b> ${time} (BD)
━━━━━━━━━━━━━━━━━━━`;
}

/**
 * Contract Tracking — Token Transfer notification
 */
function formatContractAlert({ tokenName, tokenSymbol, amount, usdValue, price, from, to, txHash, timestamp }) {
  const time = timestamp ? new Date(timestamp).toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }) : new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' });
  const bscscanTx = `https://bscscan.com/tx/${txHash}`;
  const bscscanFrom = `https://bscscan.com/address/${from}`;
  const bscscanTo = `https://bscscan.com/address/${to}`;

  let valueLine = '';
  if (usdValue !== null) {
    valueLine = `\n💵 <b>Value:</b> ~$${formatNumber(usdValue)}`;
  }

  return `📊 <b>𝗧𝗼𝗸𝗲𝗻 𝗧𝗿𝗮𝗻𝘀𝗳𝗲𝗿 𝗗𝗲𝘁𝗲𝗰𝘁𝗲𝗱</b>
━━━━━━━━━━━━━━━━━━━
💰 <b>Token:</b> ${tokenSymbol} (${tokenName})
📦 <b>Amount:</b> ${formatNumber(amount)} ${tokenSymbol}${valueLine}

📤 <b>From:</b> <a href="${bscscanFrom}">${shortAddr(from)}</a>
📥 <b>To:</b> <a href="${bscscanTo}">${shortAddr(to)}</a>

🔗 <b>Tx:</b> <a href="${bscscanTx}">View on BscScan</a>
⏰ <b>Time:</b> ${time} (BD)
━━━━━━━━━━━━━━━━━━━`;
}

/**
 * Targeted Tracking — Token sent to/from a specific address
 */
function formatTargetedAlert({ tokenName, tokenSymbol, amount, usdValue, price, from, to, txHash, timestamp, targetAddress }) {
  const time = timestamp ? new Date(timestamp).toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }) : new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' });
  const bscscanTx = `https://bscscan.com/tx/${txHash}`;
  const bscscanFrom = `https://bscscan.com/address/${from}`;
  const bscscanTo = `https://bscscan.com/address/${to}`;

  // Determine direction
  const isIncoming = to.toLowerCase() === targetAddress?.toLowerCase();
  const dirEmoji = isIncoming ? '📥' : '📤';
  const dirTitle = isIncoming ? '𝗧𝗼𝗸𝗲𝗻 𝗥𝗲𝗰𝗲𝗶𝘃𝗲𝗱' : '𝗧𝗼𝗸𝗲𝗻 𝗦𝗲𝗻𝘁';
  const fromLabel = !isIncoming ? ' 🔴 (Target Wallet)' : '';
  const toLabel = isIncoming ? ' ✅ (Target Wallet)' : '';

  let valueLine = '';
  if (usdValue !== null) {
    valueLine = `\n💵 <b>Value:</b> ~$${formatNumber(usdValue)}`;
  }

  const priceDisplay = price !== null
    ? `\n📈 <b>Price:</b> $${formatNumber(price, 6)}`
    : '';

  return `🎯 <b>${dirEmoji} ${dirTitle}</b>
━━━━━━━━━━━━━━━━━━━
💰 <b>Token:</b> ${tokenSymbol} (${tokenName})
📦 <b>Amount:</b> ${formatNumber(amount)} ${tokenSymbol}${valueLine}${priceDisplay}

📤 <b>From:</b> <a href="${bscscanFrom}">${shortAddr(from)}</a>${fromLabel}
📥 <b>To:</b> <a href="${bscscanTo}">${shortAddr(to)}</a>${toLabel}

🔗 <b>Tx:</b> <a href="${bscscanTx}">View on BscScan</a>
⏰ <b>Time:</b> ${time} (BD)
━━━━━━━━━━━━━━━━━━━`;
}

/**
 * Status message — show active trackers
 */
function formatStatus({ walletAddress, trackedContracts, trackedTargets, minUsdValue, connections }) {
  const walletLine = walletAddress
    ? `✅ <b>Tracked Wallet:</b> <code>${walletAddress}</code>`
    : `❌ <b>No wallet being tracked</b>`;

  let contractLines = '';
  if (trackedContracts && trackedContracts.length > 0) {
    contractLines = trackedContracts
      .map((c) => `  • <code>${shortAddr(c.address)}</code> — ${c.symbol || 'Unknown'}`)
      .join('\n');
    contractLines = `\n📊 <b>Tracked Contracts:</b>\n${contractLines}`;
  } else {
    contractLines = '\n📊 <b>No contracts being tracked</b>';
  }

  const connectionLines = connections
    .map((c) => `  • ${c.name}: ${c.connected ? '🟢 Connected' : '🔴 Disconnected'}`)
    .join('\n');

  let targetLines = '';
  if (trackedTargets && trackedTargets.length > 0) {
    targetLines = trackedTargets
      .map((t) => `  • <code>${shortAddr(t.contractAddress)}</code> → <code>${shortAddr(t.targetAddress)}</code> — ${t.symbol || 'Unknown'}`)
      .join('\n');
    targetLines = `\n🎯 <b>Targeted Tracking:</b>\n${targetLines}`;
  } else {
    targetLines = '\n🎯 <b>No targeted tracking active</b>';
  }

  return `📡 <b>𝗕𝗼𝘁 𝗦𝘁𝗮𝘁𝘂𝘀</b>
━━━━━━━━━━━━━━━━━━━
${walletLine}
💵 <b>Min Alert Value:</b> $${formatNumber(minUsdValue)}
${contractLines}
${targetLines}

🌐 <b>RPC Connections:</b>
${connectionLines}
━━━━━━━━━━━━━━━━━━━`;
}

module.exports = {
  formatWalletAlert,
  formatContractAlert,
  formatTargetedAlert,
  formatStatus,
  shortAddr,
  formatNumber,
};

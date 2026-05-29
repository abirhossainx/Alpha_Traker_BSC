const TelegramBot = require('node-telegram-bot-api');
const config = require('./config');
const blockchain = require('./blockchain');
const { formatWalletAlert, formatContractAlert, formatTargetedAlert, formatStatus } = require('./notification');

let bot = null;

/**
 * Validate Ethereum/BSC address format
 */
function isValidAddress(address) {
  return /^0x[a-fA-F0-9]{40}$/.test(address);
}

/**
 * Send a message to a specific chat ID
 */
async function sendMessageTo(chatId, text, options = {}) {
  try {
    await bot.sendMessage(chatId, text, {
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      ...options,
    });
  } catch (err) {
    console.error(`[Telegram] Send failed to ${chatId}: ${err.message}`);
  }
}

/**
 * Send a message to the admin chat (if configured)
 */
async function sendAdminMessage(text, options = {}) {
  if (config.telegramChatId) {
    await sendMessageTo(config.telegramChatId, text, options);
  }
}

/**
 * Handle notification from blockchain module (per-user)
 */
function handleNotification(chatId, type, data) {
  if (type === 'wallet') {
    const message = formatWalletAlert(data);
    sendMessageTo(chatId, message);
  } else if (type === 'contract') {
    const message = formatContractAlert(data);
    sendMessageTo(chatId, message);
  } else if (type === 'targeted') {
    const message = formatTargetedAlert(data);
    sendMessageTo(chatId, message);
  }
}

/**
 * Initialize Telegram bot with all command handlers
 */
function initializeBot() {
  bot = new TelegramBot(config.telegramBotToken, { polling: true });

  console.log('🤖 Telegram bot started (polling mode) — multi-user enabled');

  // ─── /start ──────────────────────────────────────
  bot.onText(/\/start/, (msg) => {
    const chatId = msg.chat.id;

    sendMessageTo(chatId, `🚀 <b>BSC Token Transfer Tracker</b>
━━━━━━━━━━━━━━━━━━━
Binance Smart Chain ট্রান্সফার ট্র্যাকিং বটে স্বাগতম!

<b>📋 কমান্ড সমূহ:</b>

<b>ওয়ালেট ট্র্যাকিং:</b>
/track <code>&lt;wallet_address&gt;</code> — ওয়ালেটে আসা টোকেন ট্র্যাক শুরু
/untrack — ওয়ালেট ট্র্যাকিং বন্ধ

<b>কন্ট্রাক্ট ট্র্যাকিং:</b>
/tracktoken <code>&lt;contract_address&gt;</code> — টোকেনের সব ট্রান্সফার ট্র্যাক
/stoptoken <code>[contract_address]</code> — কন্ট্রাক্ট ট্র্যাকিং বন্ধ
  ↳ অ্যাড্রেস ছাড়া দিলে সব বন্ধ হবে

<b>টার্গেটেড ট্র্যাকিং:</b>
/watch <code>&lt;contract&gt;</code> <code>&lt;target_address&gt;</code> — নির্দিষ্ট টোকেন নির্দিষ্ট অ্যাড্রেসে আসা/যাওয়া ট্র্যাক
/unwatch <code>[contract target_address]</code> — টার্গেটেড ট্র্যাকিং বন্ধ
  ↳ দুটো অ্যাড্রেস ছাড়া দিলে সব বন্ধ হবে

<b>সেটিংস:</b>
/setmin <code>&lt;usd_amount&gt;</code> — মিনিমাম অ্যালার্ট ভ্যালু সেট
/status — বর্তমান ট্র্যাকিং স্ট্যাটাস
━━━━━━━━━━━━━━━━━━━`);
  });

  // ─── /track <wallet> ────────────────────────────
  bot.onText(/\/track(?:\s+(.+))?/, (msg, match) => {
    const chatId = msg.chat.id;
    // Avoid matching /tracktoken
    const fullText = msg.text.trim();
    if (fullText.startsWith('/tracktoken')) return;

    const address = match[1]?.trim();

    if (!address) {
      sendMessageTo(chatId, '⚠️ ব্যবহার: <code>/track &lt;wallet_address&gt;</code>\n\nউদাহরণ:\n<code>/track 0x1234567890abcdef1234567890abcdef12345678</code>');
      return;
    }

    if (!isValidAddress(address)) {
      sendMessageTo(chatId, '❌ অবৈধ ওয়ালেট অ্যাড্রেস! সঠিক BSC অ্যাড্রেস দিন (0x...)');
      return;
    }

    const success = blockchain.startWalletTracking(chatId, address);
    if (success) {
      const status = blockchain.getStatus(chatId);
      sendMessageTo(chatId, `✅ <b>ওয়ালেট ট্র্যাকিং শুরু হয়েছে!</b>

📍 <b>Address:</b> <code>${address}</code>
💵 <b>Min Alert:</b> $${status.minUsdValue.toLocaleString()}
📡 <b>Mode:</b> শুধু আসা (incoming) BEP-20 টোকেন

⏳ এখন থেকে $${status.minUsdValue.toLocaleString()}+ মূল্যের টোকেন আসলে নোটিফিকেশন পাবেন।`);
    } else {
      sendMessageTo(chatId, '❌ ওয়ালেট ট্র্যাকিং শুরু করতে সমস্যা হয়েছে। RPC connection চেক করুন।');
    }
  });

  // ─── /untrack ────────────────────────────────────
  bot.onText(/\/untrack/, (msg) => {
    const chatId = msg.chat.id;

    blockchain.stopWalletTracking(chatId);
    sendMessageTo(chatId, '🛑 ওয়ালেট ট্র্যাকিং বন্ধ করা হয়েছে।');
  });

  // ─── /tracktoken <contract> ─────────────────────
  bot.onText(/\/tracktoken(?:\s+(.+))?/, async (msg, match) => {
    const chatId = msg.chat.id;

    const address = match[1]?.trim();

    if (!address) {
      sendMessageTo(chatId, '⚠️ ব্যবহার: <code>/tracktoken &lt;contract_address&gt;</code>\n\nউদাহরণ:\n<code>/tracktoken 0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82</code>');
      return;
    }

    if (!isValidAddress(address)) {
      sendMessageTo(chatId, '❌ অবৈধ কন্ট্রাক্ট অ্যাড্রেস! সঠিক BSC অ্যাড্রেস দিন (0x...)');
      return;
    }

    sendMessageTo(chatId, '⏳ টোকেন ট্র্যাকিং শুরু হচ্ছে...');

    const result = await blockchain.startContractTracking(chatId, address);

    if (result.alreadyTracking) {
      sendMessageTo(chatId, `ℹ️ এই কন্ট্রাক্ট ইতিমধ্যে ট্র্যাক হচ্ছে!\n<code>${address}</code>`);
    } else {
      sendMessageTo(chatId, `✅ <b>কন্ট্রাক্ট ট্র্যাকিং শুরু হয়েছে!</b>

💰 <b>Token:</b> ${result.meta?.symbol || 'Unknown'} (${result.meta?.name || 'Unknown'})
📍 <b>Contract:</b> <code>${address}</code>
📊 <b>Mode:</b> সকল ট্রান্সফার ট্র্যাক করা হবে

🔔 এখন থেকে এই টোকেনের প্রতিটি ট্রান্সফারের নোটিফিকেশন পাবেন।
বন্ধ করতে: <code>/stoptoken ${address}</code>`);
    }
  });

  // ─── /stoptoken [contract] ──────────────────────
  bot.onText(/\/stoptoken(?:\s+(.+))?/, (msg, match) => {
    const chatId = msg.chat.id;

    const address = match[1]?.trim();

    if (address && !isValidAddress(address)) {
      sendMessageTo(chatId, '❌ অবৈধ কন্ট্রাক্ট অ্যাড্রেস!');
      return;
    }

    blockchain.stopContractTracking(chatId, address || null);

    if (address) {
      sendMessageTo(chatId, `🛑 কন্ট্রাক্ট ট্র্যাকিং বন্ধ: <code>${address}</code>`);
    } else {
      sendMessageTo(chatId, '🛑 সকল কন্ট্রাক্ট ট্র্যাকিং বন্ধ করা হয়েছে।');
    }
  });

  // ─── /setmin <amount> ───────────────────────────
  bot.onText(/\/setmin(?:\s+(.+))?/, (msg, match) => {
    const chatId = msg.chat.id;

    const amountStr = match[1]?.trim();

    if (!amountStr) {
      const status = blockchain.getStatus(chatId);
      sendMessageTo(chatId, `⚠️ ব্যবহার: <code>/setmin &lt;usd_amount&gt;</code>\n\nবর্তমান মিনিমাম: $${status.minUsdValue.toLocaleString()}\n\nউদাহরণ:\n<code>/setmin 50000</code>`);
      return;
    }

    const amount = parseFloat(amountStr);
    if (isNaN(amount) || amount < 0) {
      sendMessageTo(chatId, '❌ সঠিক পরিমাণ দিন (সংখ্যা)');
      return;
    }

    blockchain.setMinUsdValue(chatId, amount);
    sendMessageTo(chatId, `✅ মিনিমাম অ্যালার্ট ভ্যালু আপডেট হয়েছে: <b>$${amount.toLocaleString()}</b>`);
  });

  // ─── /status ────────────────────────────────────
  bot.onText(/\/status/, (msg) => {
    const chatId = msg.chat.id;

    const status = blockchain.getStatus(chatId);
    sendMessageTo(chatId, formatStatus(status));
  });

  // ─── /watch <contract> <target_address> ─────────
  bot.onText(/\/watch(?:\s+(.+))?/, async (msg, match) => {
    const chatId = msg.chat.id;
    // Avoid matching /watchtoken if it ever exists
    const fullText = msg.text.trim();
    if (fullText.startsWith('/watchtoken')) return;

    const args = match[1]?.trim();

    if (!args) {
      sendMessageTo(chatId, `⚠️ ব্যবহার: <code>/watch &lt;contract_address&gt; &lt;target_address&gt;</code>\n\nউদাহরণ:\n<code>/watch 0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82 0x1234567890abcdef1234567890abcdef12345678</code>\n\nএই কমান্ড দিয়ে নির্দিষ্ট টোকেন নির্দিষ্ট অ্যাড্রেসে আসা/যাওয়া ট্র্যাক করবে।`);
      return;
    }

    const parts = args.split(/\s+/);
    if (parts.length < 2) {
      sendMessageTo(chatId, `⚠️ দুটো অ্যাড্রেস দিন: <code>/watch &lt;contract_address&gt; &lt;target_address&gt;</code>`);
      return;
    }

    const contractAddr = parts[0];
    const targetAddr = parts[1];

    if (!isValidAddress(contractAddr)) {
      sendMessageTo(chatId, '❌ অবৈধ কন্ট্রাক্ট অ্যাড্রেস! সঠিক BSC অ্যাড্রেস দিন (0x...)');
      return;
    }

    if (!isValidAddress(targetAddr)) {
      sendMessageTo(chatId, '❌ অবৈধ টার্গেট অ্যাড্রেস! সঠিক BSC অ্যাড্রেস দিন (0x...)');
      return;
    }

    sendMessageTo(chatId, '⏳ টার্গেটেড ট্র্যাকিং শুরু হচ্ছে...');

    const result = await blockchain.startTargetedTracking(chatId, contractAddr, targetAddr);

    if (result.alreadyTracking) {
      sendMessageTo(chatId, `ℹ️ এই টার্গেট ইতিমধ্যে ট্র্যাক হচ্ছে!\n<code>${contractAddr}</code> → <code>${targetAddr}</code>`);
    } else {
      sendMessageTo(chatId, `✅ <b>টার্গেটেড ট্র্যাকিং শুরু হয়েছে!</b>

💰 <b>Token:</b> ${result.meta?.symbol || 'Unknown'} (${result.meta?.name || 'Unknown'})
📝 <b>Contract:</b> <code>${contractAddr}</code>
🎯 <b>Target:</b> <code>${targetAddr}</code>
📊 <b>Mode:</b> এই টোকেন টার্গেট অ্যাড্রেসে আসা/যাওয়া দুটোই ট্র্যাক

🔔 এই টোকেন টার্গেট অ্যাড্রেসে আসলে বা বেরিয়ে গেলে নোটিফিকেশন পাবেন।
বন্ধ করতে: <code>/unwatch ${contractAddr} ${targetAddr}</code>`);
    }
  });

  // ─── /unwatch [contract target_address] ───────
  bot.onText(/\/unwatch(?:\s+(.+))?/, (msg, match) => {
    const chatId = msg.chat.id;

    const args = match[1]?.trim();

    if (args) {
      const parts = args.split(/\s+/);
      if (parts.length < 2) {
        sendMessageTo(chatId, `⚠️ দুটো অ্যাড্রেস দিন: <code>/unwatch &lt;contract_address&gt; &lt;target_address&gt;</code>\nবা সব বন্ধ করতে: <code>/unwatch</code>`);
        return;
      }

      const contractAddr = parts[0];
      const targetAddr = parts[1];

      if (!isValidAddress(contractAddr) || !isValidAddress(targetAddr)) {
        sendMessageTo(chatId, '❌ অবৈধ অ্যাড্রেস!');
        return;
      }

      blockchain.stopTargetedTracking(chatId, contractAddr, targetAddr);
      sendMessageTo(chatId, `🛑 টার্গেটেড ট্র্যাকিং বন্ধ:\n<code>${contractAddr}</code> → <code>${targetAddr}</code>`);
    } else {
      blockchain.stopTargetedTracking(chatId, null, null);
      sendMessageTo(chatId, '🛑 সকল টার্গেটেড ট্র্যাকিং বন্ধ করা হয়েছে।');
    }
  });

  // ─── Error handling ─────────────────────────────
  bot.on('polling_error', (err) => {
    console.error(`[Telegram] Polling error: ${err.message}`);
  });

  return bot;
}

module.exports = {
  initializeBot,
  sendMessageTo,
  sendAdminMessage,
  handleNotification,
};

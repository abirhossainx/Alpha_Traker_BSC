const { initializeBot, sendAdminMessage, handleNotification } = require('./bot');
const blockchain = require('./blockchain');

async function main() {
  console.log('');
  console.log('╔══════════════════════════════════════════╗');
  console.log('║   🔗 BSC Token Transfer Tracker Bot     ║');
  console.log('║   Binance Smart Chain Monitor            ║');
  console.log('║   🌐 Multi-User Mode                    ║');
  console.log('╚══════════════════════════════════════════╝');
  console.log('');

  // 1. Initialize Telegram Bot
  initializeBot();

  // 2. Initialize Blockchain connections (dual RPC)
  await blockchain.initialize(handleNotification);

  // 3. Send startup message to admin (if configured)
  const connections = blockchain.getConnectionStatus();
  const connectionInfo = connections
    .map((c) => `  ${c.connected ? '🟢' : '🔴'} ${c.name}`)
    .join('\n');

  await sendAdminMessage(`🟢 <b>বট চালু হয়েছে!</b>

🌐 <b>RPC Connections:</b>
${connectionInfo}

🌍 <b>Mode:</b> Multi-User (যে কেউ ব্যবহার করতে পারবে)
📋 কমান্ড দেখতে /start টাইপ করুন।`);

  console.log('');
  console.log('✅ Bot is running in multi-user mode! Waiting for commands...');
  console.log('   Any Telegram user can interact with the bot.');
  console.log('   Press Ctrl+C to stop.');
  console.log('');

  // 4. Graceful shutdown
  const shutdown = async (signal) => {
    console.log(`\n${signal} received. Shutting down gracefully...`);
    try {
      await sendAdminMessage('🔴 <b>বট বন্ধ হচ্ছে...</b>');
    } catch (e) {
      // ignore
    }
    await blockchain.shutdown();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  // Keep process alive
  process.on('uncaughtException', (err) => {
    console.error('Uncaught Exception:', err.message);
  });

  process.on('unhandledRejection', (reason) => {
    console.error('Unhandled Rejection:', reason);
  });
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});

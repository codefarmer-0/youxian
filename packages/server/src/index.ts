import { createServerApp } from './app.js';

async function main() {
  const app = createServerApp();
  const info = await app.start();
  console.log(`[youxian-penghu-server] listening on ${info.baseUrl} (WS: ${info.wsUrl})`);
  console.log(
    `[youxian-penghu-server] env=${app.config.nodeEnv} db=${app.config.dbPath} sandboxPay=${app.config.sandboxPayment}`
  );

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[youxian-penghu-server] received ${signal}, shutting down gracefully...`);
    await app.stop();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[youxian-penghu-server] fatal startup error:', err);
  process.exit(1);
});

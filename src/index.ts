import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { loadConfig } from './config.js';
import { createStore } from './store.js';
import { createMailer, createSmtpTransport } from './mailer.js';
import { buildServer } from './server.js';
import { createBot } from './bot.js';

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = resolve(here, '../public');

const config = loadConfig();
const store = createStore(config.DB_PATH);

const mailer = createMailer({
  transport: createSmtpTransport(config.SMTP_USER, config.SMTP_PASS),
  store,
  siteUrl: config.SITE_URL,
  authorName: config.AUTHOR_NAME,
  mailTo: config.MAIL_TO,
  mailFrom: config.SMTP_USER,
});

// Добираем письма, не ушедшие с первого раза. unref, чтобы таймер
// не держал процесс при остановке.
const retryTimer = setInterval(() => {
  mailer.retryPending().catch((err) => console.error('[mail] retry failed:', err));
}, 60_000);
retryTimer.unref();

const app = await buildServer({
  store,
  mailer,
  botUsername: config.BOT_USERNAME,
  publicDir,
});

await app.listen({ port: config.PORT, host: '0.0.0.0' });
console.log(`[http] listening on :${config.PORT}`);

const bot = createBot({ token: config.BOT_TOKEN, store, siteUrl: config.SITE_URL });

// Бот не должен ронять сайт: если токен неверный, HTTP продолжает работать.
void bot
  .start({ onStart: (me) => console.log(`[bot] @${me.username} started`) })
  .catch((err) => console.error('[bot] failed to start:', err));

async function shutdown(signal: string) {
  console.log(`[app] ${signal} received, shutting down`);
  clearInterval(retryTimer);
  await bot.stop().catch(() => {});
  await app.close();
  store.close();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

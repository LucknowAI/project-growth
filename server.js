import { createApp } from './server/app.js';
import { createLlm } from './server/llm.js';
import { createNews } from './server/news.js';
import { memoryStore, mysqlStore } from './server/store.js';

const { DEEPINFRA_API_KEY, APP_PASSWORD, SESSION_SECRET, DATABASE_URL, DATABASE_TLS, PORT = 3000 } = process.env;

const missing = Object.entries({ DEEPINFRA_API_KEY, APP_PASSWORD, SESSION_SECRET }).filter(([, v]) => !v?.trim()).map(([k]) => k);
if (missing.length) {
  console.error(`Not started. Missing settings: ${missing.join(', ')}`);
  process.exit(1);
}

if (DATABASE_URL && !URL.canParse(DATABASE_URL)) {
  console.error('Not started. DATABASE_URL is not a valid address. Encode special characters in the password, such as # as %23.');
  process.exit(1);
}

// Hostinger's address says localhost, which Node may read as IPv6. Its MySQL expects 127.0.0.1.
const databaseUrl = DATABASE_URL?.replace('@localhost:', '@127.0.0.1:');
const store = databaseUrl ? mysqlStore(databaseUrl, { tls: DATABASE_TLS !== 'off' }) : memoryStore();
if (APP_PASSWORD.trim().length < 10) {
  console.error('Not started. APP_PASSWORD must have at least 10 characters.');
  process.exit(1);
}
if (store.kind === 'memory') console.warn('DATABASE_URL is not set. Campaigns and lessons will be lost when the app restarts.');

// Hostinger loads this file with require(), which does not allow top-level await.
async function start() {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await store.init();
      break;
    } catch (error) {
      console.error(`Database not ready (attempt ${attempt} of 5): ${error.message}`);
      if (attempt === 5) {
        if (/ssl|tls|certificate/i.test(error.message)) console.error('This database does not offer verified encryption. If it is on a private network, set DATABASE_TLS=off.');
        process.exit(1);
      }
      await new Promise((resolve) => { setTimeout(resolve, attempt * 1000); });
    }
  }

  const app = createApp({
    store, llm: createLlm({ apiKey: DEEPINFRA_API_KEY.trim() }), news: createNews(), password: APP_PASSWORD.trim(), secret: SESSION_SECRET.trim(),
  });
  const server = app.listen(PORT, () => console.log(`Listening on ${PORT} (${store.kind})`));

  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.on(signal, async () => {
      await app.locals.stopActive();
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 3000).unref();
    });
  }
}

start().catch((error) => {
  console.error(`Not started. ${error.message}`);
  process.exit(1);
});

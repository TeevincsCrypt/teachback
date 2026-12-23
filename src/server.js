import { env } from './env.js';
import { Store } from './store.js';
import { createApp } from './app.js';
import { createTranslator } from './signspeak.js';

const store = new Store(env.dataDir);
const maxAge = env.retentionHours * 3600_000;
store.purge(maxAge);
setInterval(() => store.purge(maxAge), 10 * 60_000).unref();

const translator = createTranslator({ apiKey: env.apiKey });
createApp({ store, translator, translationsPerHour: env.translationsPerHour, retentionHours: env.retentionHours }).listen(env.port, () => {
  console.log(`TEACHBACK is running at http://localhost:${env.port}`);
  if (!translator.configured) console.log('SIGN_SPEAK_API_KEY is not set: videos can be recorded but not translated.');
});

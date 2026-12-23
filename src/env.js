// Loads .env for local runs. Hosting platforms set real environment variables.
try { process.loadEnvFile(new URL('../.env', import.meta.url)); } catch { /* no .env file */ }

const number = (name, fallback) => {
  const n = Number(process.env[name]);
  return process.env[name] && Number.isFinite(n) && n > 0 ? n : fallback;
};

export const env = {
  port: number('PORT', 3000),
  dataDir: process.env.DATA_DIR || new URL('../data', import.meta.url).pathname,
  apiKey: process.env.SIGN_SPEAK_API_KEY || '',
  retentionHours: number('RETENTION_HOURS', 24),
  translationsPerHour: number('TRANSLATIONS_PER_HOUR', 60),
};

// Entry point: read config from the environment, open storage, seed, listen.

import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { openDb } from './db.js';
import { seedIfEmpty } from './seed.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isProduction = process.env.NODE_ENV === 'production';

let secret = process.env.SESSION_SECRET;
if (!secret) {
  if (isProduction) {
    console.error('SESSION_SECRET must be set in production.');
    process.exit(1);
  }
  secret = crypto.randomBytes(32).toString('hex');
  console.warn('SESSION_SECRET not set – using a random one (you will be signed out on restart).');
}

const db = await openDb({
  databaseUrl: process.env.DATABASE_URL,
  sqliteFile: process.env.SQLITE_FILE || path.join(root, 'data', 'folio.db'),
});
if (await seedIfEmpty(db, { password: process.env.DEMO_PASSWORD || 'demo1234' })) {
  console.log('Seeded demo accounts: alice@example.com, bob@example.com, carol@example.com');
}

const app = createApp({
  db,
  secret,
  secureCookies: isProduction,
  staticDir: path.join(root, 'dist'),
});
if (isProduction) app.set('trust proxy', 1); // behind Render's proxy, so secure cookies work

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => console.log(`Folio running on http://localhost:${port} (storage: ${db.kind})`));

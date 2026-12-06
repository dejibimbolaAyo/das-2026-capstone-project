// Build 3 + Build 5: settings come from the environment, with safe defaults.

import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const DEFAULT_PORT = 3000;

export function loadConfig(env = process.env) {
  let port = DEFAULT_PORT;
  const raw = env.PORT;
  if (raw !== undefined && raw !== '') {
    if (!/^\d+$/.test(raw) || Number(raw) > 65535) {
      throw new Error(`PORT must be a whole number from 0 to 65535, but it is "${raw}"`);
    }
    port = Number(raw);
  }
  const dbPath = env.DB_PATH || path.join(projectRoot, 'data', 'ticketing.db');
  return Object.freeze({ port, publicDir: path.join(projectRoot, 'public'), dbPath });
}
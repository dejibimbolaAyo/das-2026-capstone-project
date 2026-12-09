import { fileURLToPath } from 'node:url';

const portValue = process.env.PORT;
export const PORT = portValue === undefined || portValue === '' ? 3000 : Number(portValue);

if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535) {
  throw new RangeError('PORT must be an integer between 0 and 65535');
}

// Where the server keeps its SQLite file. data/ is in .gitignore.
const DEFAULT_DATABASE_PATH = fileURLToPath(new URL('../data/ticketing.db', import.meta.url));
export const DATABASE_PATH = process.env.DATABASE_PATH || DEFAULT_DATABASE_PATH;

// Build 9: the secret that signs login tokens. Set AUTH_SECRET to a long random
// string (at least 16 characters) and never commit it. If it is not set, the
// server makes a random one each time it starts, so everyone is logged out on
// a restart.
export const AUTH_SECRET = process.env.AUTH_SECRET || undefined;

// How long an unpaid booking holds its seats before it expires.
export const HOLD_MINUTES = 10;

// How long a waitlist offer holds freed seats before they pass to the next person.
export const OFFER_MINUTES = 30;

// How often the server looks for expired holds and offers.
export const MAINTENANCE_INTERVAL_SECONDS = 30;

// The secret that signs QR ticket tokens. It must differ from AUTH_SECRET, and
// the server will not start without it: a random one would make every issued
// ticket invalid after a restart.
export const TICKET_SECRET = process.env.TICKET_SECRET || undefined;

// Attempts allowed per client address in each window.
export const LOGIN_RATE_LIMIT = Object.freeze({ limit: 10, windowMs: 15 * 60 * 1000 });
export const CHECKIN_RATE_LIMIT = Object.freeze({ limit: 60, windowMs: 60 * 1000 });

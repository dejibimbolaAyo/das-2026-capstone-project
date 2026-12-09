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

// Build 10: how long an unpaid booking holds its seats, how long a waitlist
// offer holds them, and how often the maintenance job looks for expired ones.
export const BOOKING_HOLD_MINUTES = Number(process.env.BOOKING_HOLD_MINUTES || 10);
export const OFFER_MINUTES = Number(process.env.OFFER_MINUTES || 15);
export const MAINTENANCE_INTERVAL_MS = Number(process.env.MAINTENANCE_INTERVAL_MS || 30_000);

// Build 11: the secret that signs the codes in ticket QRs. It must be different
// from AUTH_SECRET and must never be committed (see .env.example). Without it the
// server makes a random one per start, so QR codes stop working after a restart.
export const TICKET_SECRET = process.env.TICKET_SECRET || undefined;

// Build 11: attempts allowed per IP address in each window (default one minute).
export const RATE_LIMIT_WINDOW_MS = Number(process.env.RATE_LIMIT_WINDOW_MS || 60_000);
export const LOGIN_RATE_LIMIT = Number(process.env.LOGIN_RATE_LIMIT || 30);
export const CHECKIN_RATE_LIMIT = Number(process.env.CHECKIN_RATE_LIMIT || 120);

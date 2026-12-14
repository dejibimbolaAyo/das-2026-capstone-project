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

// Build 9: a separate secret for signing QR ticket tokens.
// Never reuse AUTH_SECRET or commit the actual secret.
export const TICKET_SECRET = process.env.TICKET_SECRET || undefined;

// Build 8: time limits for unpaid bookings and waitlist offers.
function readPositiveMinutes(name, defaultValue) {
  const rawValue = process.env[name];

  if (rawValue === undefined || rawValue === '') {
    return defaultValue;
  }

  const value = Number(rawValue);

  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a positive whole number of minutes`);
  }

  return value;
}

export const BOOKING_HOLD_MINUTES = readPositiveMinutes(
  'BOOKING_HOLD_MINUTES',
  15,
);

export const WAITLIST_OFFER_MINUTES = readPositiveMinutes(
  'WAITLIST_OFFER_MINUTES',
  10,
);

export const BOOKING_HOLD_MS = BOOKING_HOLD_MINUTES * 60 * 1000;
export const WAITLIST_OFFER_MS = WAITLIST_OFFER_MINUTES * 60 * 1000;

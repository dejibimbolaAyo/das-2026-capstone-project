import { fileURLToPath } from 'node:url';

const portValue = process.env.PORT;
export const PORT = portValue === undefined || portValue === '' ? 3000 : Number(portValue);

if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535) {
  throw new RangeError('PORT must be an integer between 0 and 65535');
}

// Where the server keeps its SQLite file. data/ is in .gitignore.
const DEFAULT_DATABASE_PATH = fileURLToPath(new URL('../data/ticketing.db', import.meta.url));
export const DATABASE_PATH = process.env.DATABASE_PATH || DEFAULT_DATABASE_PATH;

// AUTH_SECRET must be supplied through the environment variable and contain
// at least 16 characters. Never commit the secret.
export const AUTH_SECRET = process.env.AUTH_SECRET || undefined;
// Signs QR ticket tokens. Must differ from AUTH_SECRET. Never commit it.
export const TICKET_SECRET = process.env.TICKET_SECRET || undefined;
// Select the caller identity mechanism. Build 9 bearer authentication
// remains the default; x-user-id can be enabled for Build 4 compatibility.
const identityModeValue = process.env.IDENTITY_MODE || 'bearer';

if (!['bearer', 'x-user-id'].includes(identityModeValue)) {
  throw new RangeError("IDENTITY_MODE must be either 'bearer' or 'x-user-id'");
}

export const IDENTITY_MODE = identityModeValue;

import { createHmac, timingSafeEqual } from 'node:crypto';

function requireSecret(secret) {
  if (typeof secret !== 'string' || secret.length < 16) {
    throw new TypeError('The ticket secret must be a string of at least 16 characters');
  }
}

const sign = (data, secret) => createHmac('sha256', secret).update(data).digest();

// The payload holds only the booking reference (r) and the issue time (iat).
// Never put a name or an email in here: anyone can read a QR code.
export function signTicket(reference, secret, { now = Date.now } = {}) {
  requireSecret(secret);
  const payload = Buffer.from(
    JSON.stringify({ r: reference, iat: Math.floor(now() / 1000) }),
  ).toString('base64url');
  return `${payload}.${sign(payload, secret).toString('base64url')}`;
}

// Returns { reference, issuedAt }, or null for anything wrong.
export function verifyTicket(token, secret) {
  requireSecret(secret);
  const parts = String(token).split('.');
  if (parts.length !== 2) return null;
  const [payload, signature] = parts;

  const expected = sign(payload, secret);
  const actual = Buffer.from(signature, 'base64url');
  // Compare in constant time so the comparison does not leak how many bytes matched.
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;

  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (typeof claims.r !== 'string' || claims.r === '') return null;
    return { reference: claims.r, issuedAt: claims.iat };
  } catch {
    return null;
  }
}
import { createHmac, timingSafeEqual } from 'node:crypto';

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const signatureFor = (payload, secret) => createHmac('sha256', secret).update(payload).digest();

function requireSecret(secret) {
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new TypeError('TICKET_SECRET must be a string of at least 32 characters');
  }
}

export function signTicketToken(reference, secret, { now = Date.now } = {}) {
  requireSecret(secret);
  if (typeof reference !== 'string' || !reference.trim()) {
    throw new TypeError('A booking reference is required to issue a ticket token');
  }
  const payload = encode({ reference: reference.trim(), iat: Math.floor(now() / 1000) });
  return `${payload}.${signatureFor(payload, secret).toString('base64url')}`;
}

export function verifyTicketToken(token, secret, { now = Date.now } = {}) {
  requireSecret(secret);
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;

  try {
    const [payload, encodedSignature] = parts;
    const expected = signatureFor(payload, secret);
    const actual = Buffer.from(encodedSignature, 'base64url');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;

    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (
      !claims ||
      typeof claims !== 'object' ||
      Array.isArray(claims) ||
      Object.keys(claims).length !== 2 ||
      typeof claims.reference !== 'string' ||
      !claims.reference.trim() ||
      !Number.isSafeInteger(claims.iat) ||
      claims.iat > Math.floor(now() / 1000)
    ) {
      return null;
    }
    return { reference: claims.reference, iat: claims.iat };
  } catch {
    return null;
  }
}

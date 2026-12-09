import { createHmac, timingSafeEqual } from 'node:crypto';

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

function requireSecret(secret) {
  if (typeof secret !== 'string' || secret.length < 16) {
    throw new TypeError('TICKET_SECRET must be a string of at least 16 characters');
  }
}

function signData(data, secret) {
  return createHmac('sha256', secret).update(data).digest();
}

export function signTicket({ bookingReference, issuedAt = Date.now() }, secret) {
  requireSecret(secret);
  if (typeof bookingReference !== 'string' || !bookingReference) {
    throw new TypeError('A ticket needs a booking reference');
  }
  const payload = encode({ ref: bookingReference, iat: issuedAt });
  const header = encode({ alg: 'HS256', typ: 'TICKET' });
  const signature = signData(`${header}.${payload}`, secret).toString('base64url');
  return `${header}.${payload}.${signature}`;
}

export function verifyTicket(token, secret) {
  requireSecret(secret);
  const parts = String(token).split('.');
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  try {
    const headerValue = JSON.parse(Buffer.from(header, 'base64url').toString());
    if (headerValue.alg !== 'HS256' || headerValue.typ !== 'TICKET') return null;
    const expected = signData(`${header}.${payload}`, secret);
    const actual = Buffer.from(signature, 'base64url');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (typeof claims.ref !== 'string' || !claims.ref || typeof claims.iat !== 'number') return null;
    return claims;
  } catch {
    return null;
  }
}

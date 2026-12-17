import { createHmac, timingSafeEqual } from 'node:crypto';

const REQUIRED_FIELDS = ['bookingRef', 'eventId', 'issuedAt', 'ticketId'];

function requireSecret(secret) {
  if (typeof secret !== 'string' || secret.length === 0) {
    throw new Error('TICKET_SECRET is required to sign or verify ticket tokens');
  }
}

function validPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
  const keys = Object.keys(payload).sort();
  return keys.length === REQUIRED_FIELDS.length &&
    keys.every((key, index) => key === REQUIRED_FIELDS[index]) &&
    REQUIRED_FIELDS.every((key) => typeof payload[key] === 'string' && payload[key].length > 0);
}

function signature(payloadPart, secret) {
  return createHmac('sha256', secret).update(payloadPart).digest('base64url');
}

export function signTicket(payload, secret = process.env.TICKET_SECRET) {
  requireSecret(secret);
  if (!validPayload(payload)) throw new TypeError('Ticket payload must contain ticketId, eventId, bookingRef, and issuedAt');
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${encodedPayload}.${signature(encodedPayload, secret)}`;
}

export function verifyTicket(token, secret = process.env.TICKET_SECRET) {
  requireSecret(secret);
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [encodedPayload, providedSignature] = parts;
  const expected = Buffer.from(signature(encodedPayload, secret), 'base64url');
  let actual;
  try {
    actual = Buffer.from(providedSignature, 'base64url');
  } catch {
    return null;
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;

  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    return validPayload(payload) ? payload : null;
  } catch {
    return null;
  }
}

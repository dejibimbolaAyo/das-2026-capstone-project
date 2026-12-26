import { createHmac, timingSafeEqual } from 'node:crypto';

export class TicketTokenError extends Error {
  constructor() {
    super('Invalid ticket code');
    this.name = 'TicketTokenError';
  }
}

function invalidTicketToken() {
  return new TicketTokenError();
}

function getSecret() {
  const secret = process.env.TICKET_SECRET;
  if (typeof secret !== 'string' || secret.length === 0) {
    throw new Error('TICKET_SECRET is not configured');
  }
  if (secret === process.env.JWT_SECRET) {
    throw new Error('TICKET_SECRET must differ from JWT_SECRET');
  }
  return secret;
}

function encodeJson(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function decodeJson(segment) {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) throw invalidTicketToken();
  const decoded = Buffer.from(segment, 'base64url');
  if (decoded.toString('base64url') !== segment) throw invalidTicketToken();
  try {
    return JSON.parse(decoded.toString('utf8'));
  } catch {
    throw invalidTicketToken();
  }
}

function sign(input, secret) {
  return createHmac('sha256', secret).update(input).digest('base64url');
}

function hasTicketClaims(payload) {
  return payload !== null
    && typeof payload === 'object'
    && !Array.isArray(payload)
    && Object.keys(payload).length === 2
    && typeof payload.bookingReference === 'string'
    && payload.bookingReference.length > 0
    && Number.isSafeInteger(payload.iat)
    && payload.iat > 0;
}

export function signTicketToken(bookingReference, issuedAt = Math.floor(Date.now() / 1000)) {
  const payload = { bookingReference, iat: issuedAt };
  if (!hasTicketClaims(payload)) {
    throw new TypeError('Ticket token requires a booking reference and issued-at time');
  }
  const encodedPayload = encodeJson(payload);
  return `${encodedPayload}.${sign(encodedPayload, getSecret())}`;
}

export function verifyTicketToken(token) {
  if (typeof token !== 'string') throw invalidTicketToken();
  const parts = token.split('.');
  if (parts.length !== 2 || parts.some((part) => part.length === 0)) {
    throw invalidTicketToken();
  }

  const [encodedPayload, encodedSignature] = parts;
  const payload = decodeJson(encodedPayload);
  if (!hasTicketClaims(payload) || !/^[A-Za-z0-9_-]+$/.test(encodedSignature)) {
    throw invalidTicketToken();
  }

  const signature = Buffer.from(encodedSignature, 'base64url');
  if (signature.toString('base64url') !== encodedSignature) throw invalidTicketToken();
  const expectedSignature = Buffer.from(sign(encodedPayload, getSecret()), 'base64url');
  if (signature.length !== expectedSignature.length
    || !timingSafeEqual(signature, expectedSignature)) {
    throw invalidTicketToken();
  }
  return payload;
}

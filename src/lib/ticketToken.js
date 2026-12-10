// Build 9: the signed code inside a ticket's QR.
//
// A code is  reference.issuedAt.signature
//   reference  the booking reference, for example K7M2Q9XA
//   issuedAt   seconds since 1970, when the code was made
//   signature  HMAC-SHA256 of "reference.issuedAt", base64url
//
// It holds NO name and NO email: whoever photographs a ticket learns nothing
// about the person. Signing is not encryption: anyone can READ the reference,
// but nobody can make a code for another booking without the secret.
//
// This secret must differ from the one that signs login tokens (AUTH_SECRET), so
// that a leaked ticket code can never be turned into a login, or the reverse.

import { createHmac, timingSafeEqual } from 'node:crypto';

const MIN_SECRET_LENGTH = 16;
const REFERENCE_PATTERN = /^[A-Z0-9]{4,32}$/;

function requireSecret(secret) {
  if (typeof secret !== 'string' || secret.length < MIN_SECRET_LENGTH) {
    throw new TypeError(`The ticket secret must be a string of at least ${MIN_SECRET_LENGTH} characters`);
  }
}

const sign = (data, secret) => createHmac('sha256', secret).update(data).digest();

export function signTicket(reference, secret, { now = Date.now } = {}) {
  requireSecret(secret);
  const issuedAt = Math.floor(now() / 1000);
  const data = `${reference}.${issuedAt}`;
  return `${data}.${sign(data, secret).toString('base64url')}`;
}

// Returns { reference, issuedAt }, or null for anything wrong: not a code at all,
// edited, made up, or signed with another secret.
export function verifyTicket(code, secret) {
  requireSecret(secret);
  if (typeof code !== 'string') return null;
  const parts = code.trim().split('.');
  if (parts.length !== 3) return null;
  const [reference, issuedAtText, signature] = parts;
  if (!REFERENCE_PATTERN.test(reference) || !/^\d{1,12}$/.test(issuedAtText)) return null;

  const expected = sign(`${reference}.${issuedAtText}`, secret);
  const actual = Buffer.from(signature, 'base64url');
  // Compared in constant time, so the time taken does not hint at how many
  // leading bytes of a forged signature were right.
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  return { reference, issuedAt: Number(issuedAtText) };
}

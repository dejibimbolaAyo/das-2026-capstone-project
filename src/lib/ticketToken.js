// The token inside a ticket's QR code: v1.<booking reference>.<issued at>.<signature>
//
// It holds only the booking reference and when it was issued, never a name or
// an email, so a photo of the QR code reveals nothing about the attendee. The
// signature is an HMAC-SHA256 of the first two fields, made with a secret only
// the server knows, so a code that was edited or made up cannot be accepted.
// It is signed, not encrypted: anyone can read what is in it.

import { createHmac, timingSafeEqual } from 'node:crypto';
import { requireSecret } from './token.js';

const VERSION = 'v1';
const REFERENCE = /^[A-Z0-9]{1,32}$/;
const SECONDS = /^\d{1,12}$/;

const sign = (data, secret) => createHmac('sha256', secret).update(data).digest();

export function signTicket({ reference, issuedAt }, secret) {
  requireSecret(secret);
  if (!REFERENCE.test(reference)) throw new TypeError('A ticket needs a booking reference');
  const seconds = Math.floor(new Date(issuedAt).getTime() / 1000);
  if (!Number.isInteger(seconds) || seconds < 0) throw new TypeError('A ticket needs a valid issue time');

  const signed = `${VERSION}.${reference}.${seconds}`;
  return `${signed}.${sign(signed, secret).toString('base64url')}`;
}

// The booking reference and issue time, or null for anything that is not a
// genuine ticket token made with this secret.
export function verifyTicket(token, secret) {
  requireSecret(secret);
  const parts = String(token).split('.');
  if (parts.length !== 4) return null;
  const [version, reference, seconds, signature] = parts;
  if (version !== VERSION || !REFERENCE.test(reference) || !SECONDS.test(seconds)) return null;

  const expected = sign(`${version}.${reference}.${seconds}`, secret);
  const actual = Buffer.from(signature, 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;

  return { reference, issuedAt: new Date(Number(seconds) * 1000) };
}

import {
  createHmac,
  timingSafeEqual,
} from 'node:crypto';

import { DomainError } from '../domain/errors.js';

function getSecret() {
  const secret = process.env.TICKET_TOKEN_SECRET;

  if (!secret || secret.length < 32) {
    throw new Error(
      'TICKET_TOKEN_SECRET must contain at least 32 characters'
    );
  }

  return secret;
}

function sign(value) {
  return createHmac('sha256', getSecret())
    .update(value)
    .digest('base64url');
}

export function signTicketToken(reference, issuedAt = Date.now()) {
  const payload = {
    reference,
    issuedAt,
  };

  const encoded = Buffer
    .from(JSON.stringify(payload))
    .toString('base64url');

  return `${encoded}.${sign(encoded)}`;
}

export function verifyTicketToken(token) {
  try {
    if (typeof token !== 'string') {
      throw new Error('Invalid token');
    }

    const parts = token.split('.');

    if (parts.length !== 2) {
      throw new Error('Invalid token');
    }

    const [encoded, suppliedSignature] = parts;
    const expectedSignature = sign(encoded);

    const supplied = Buffer.from(suppliedSignature);
    const expected = Buffer.from(expectedSignature);

    if (
      supplied.length !== expected.length ||
      !timingSafeEqual(supplied, expected)
    ) {
      throw new Error('Invalid signature');
    }

    const payload = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    );

    if (
      typeof payload.reference !== 'string' ||
      !payload.reference ||
      !Number.isFinite(payload.issuedAt)
    ) {
      throw new Error('Invalid payload');
    }

    return payload;
  } catch {
    throw new DomainError(
      'INVALID_TICKET_TOKEN',
      'This ticket code is invalid or has been altered.'
    );
  }
}
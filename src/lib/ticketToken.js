import { createHmac, timingSafeEqual } from 'node:crypto';

function requireSecret(secret) {
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new TypeError(
      'The ticket signing secret must be at least 32 characters',
    );
  }
}

function sign(payload, secret) {
  return createHmac('sha256', secret)
    .update(payload)
    .digest('base64url');
}

export function signTicketToken(
  bookingReference,
  secret,
  { now = Date.now } = {},
) {
  requireSecret(secret);

  if (
    typeof bookingReference !== 'string' ||
    bookingReference.trim() === ''
  ) {
    throw new TypeError('A valid booking reference is required');
  }

  const payload = Buffer.from(
    JSON.stringify({
      bookingReference,
      issuedAt: Math.floor(now() / 1000),
    }),
  ).toString('base64url');

  const signature = sign(payload, secret);

  return `${payload}.${signature}`;
}

export function verifyTicketToken(
  token,
  secret,
  { now = Date.now } = {},
) {
  requireSecret(secret);

  if (typeof token !== 'string' || token.length > 2048) {
    return null;
  }

  const parts = token.split('.');

  if (parts.length !== 2) {
    return null;
  }

  const [payload, suppliedSignature] = parts;

  try {
    const expectedSignature = Buffer.from(
      sign(payload, secret),
      'base64url',
    );

    const actualSignature = Buffer.from(
      suppliedSignature,
      'base64url',
    );

    if (
      actualSignature.length !== expectedSignature.length ||
      !timingSafeEqual(actualSignature, expectedSignature)
    ) {
      return null;
    }

    const claims = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    );

    if (
      !claims ||
      typeof claims !== 'object' ||
      Array.isArray(claims) ||
      Object.keys(claims).length !== 2 ||
      typeof claims.bookingReference !== 'string' ||
      claims.bookingReference.trim() === '' ||
      !Number.isSafeInteger(claims.issuedAt) ||
      claims.issuedAt < 0 ||
      claims.issuedAt > Math.floor(now() / 1000)
    ) {
      return null;
    }

    return claims;
  } catch {
    return null;
  }
}

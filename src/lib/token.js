import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError } from '../domain/errors.js';

const DEFAULT_EXPIRY_SECONDS = 60 * 60;

function getSecret(secret) {
  const value = secret ?? process.env.TOKEN_SECRET;

  if (typeof value !== 'string' || value.length < 32) {
    throw new Error('TOKEN_SECRET must contain at least 32 characters');
  }

  return value;
}

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function signature(input, secret) {
  return createHmac('sha256', secret).update(input).digest();
}

export function signToken(payload, {
  secret,
  expiresIn = DEFAULT_EXPIRY_SECONDS,
  now = Date.now(),
} = {}) {
  const key = getSecret(secret);

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new TypeError('Token payload must be an object');
  }

  if (!Number.isInteger(expiresIn) || expiresIn <= 0) {
    throw new TypeError('Token expiry must be a positive number of seconds');
  }

  const issuedAt = Math.floor(now / 1000);
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const body = encode({
    ...payload,
    iat: issuedAt,
    exp: issuedAt + expiresIn,
  });

  const input = `${header}.${body}`;
  const signed = signature(input, key).toString('base64url');

  return `${input}.${signed}`;
}

export function verifyToken(token, { secret, now = Date.now() } = {}) {
  const unauthenticated = () => {
    throw new DomainError('UNAUTHENTICATED', 'A valid login token is required');
  };

  if (typeof token !== 'string') return unauthenticated();

  const parts = token.split('.');
  if (parts.length !== 3) return unauthenticated();

  const [headerPart, bodyPart, signaturePart] = parts;

  try {
    const header = JSON.parse(Buffer.from(headerPart, 'base64url').toString('utf8'));
    const payload = JSON.parse(Buffer.from(bodyPart, 'base64url').toString('utf8'));

    if (!header || header.alg !== 'HS256') return unauthenticated();

    const key = getSecret(secret);
    const expected = signature(`${headerPart}.${bodyPart}`, key);
    const actual = Buffer.from(signaturePart, 'base64url');

    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      return unauthenticated();
    }

    const currentTime = Math.floor(now / 1000);

    if (
      !payload ||
      typeof payload !== 'object' ||
      typeof payload.exp !== 'number' ||
      typeof payload.iat !== 'number' ||
      payload.exp <= currentTime ||
      payload.iat > currentTime
    ) {
      return unauthenticated();
    }

    return payload;
  } catch {
    return unauthenticated();
  }
}

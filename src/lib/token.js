
import {
  createHmac,
  timingSafeEqual
} from 'node:crypto';

const TOKEN_SECRET = process.env.TOKEN_SECRET;

if (!TOKEN_SECRET || TOKEN_SECRET.length < 32) {
  throw new Error('TOKEN_SECRET must be set and contain at least 32 characters');
}

const TOKEN_LIFETIME = 60 * 60;

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

// Create a signed token
export function signToken(payload) {
  const now = Math.floor(Date.now() / 1000);

  const header = {
    alg: 'HS256',
    typ: 'JWT'
  };

  const body = {
    ...payload,
    iat: now,
    exp: now + TOKEN_LIFETIME
  };

  const unsignedToken = `${encode(header)}.${encode(body)}`;

  const signature = createHmac('sha256', TOKEN_SECRET)
    .update(unsignedToken)
    .digest('base64url');

  return `${unsignedToken}.${signature}`;
}

// Verify a signed token
export function verifyToken(token) {
  try {
    const parts = token.split('.');

    if (parts.length !== 3) {
      return null;
    }

    const [headerPart, bodyPart, signaturePart] = parts;

    const header = JSON.parse(
      Buffer.from(headerPart, 'base64url').toString()
    );

    if (header.alg !== 'HS256' || header.typ !== 'JWT') {
      return null;
    }

    const unsignedToken = `${headerPart}.${bodyPart}`;

    const expectedSignature = createHmac('sha256', TOKEN_SECRET)
      .update(unsignedToken)
      .digest();

    const actualSignature = Buffer.from(signaturePart, 'base64url');

    if (
      actualSignature.length !== expectedSignature.length ||
      !timingSafeEqual(actualSignature, expectedSignature)
    ) {
      return null;
    }

    const payload = JSON.parse(
      Buffer.from(bodyPart, 'base64url').toString()
    );

    const now = Math.floor(Date.now() / 1000);

    if (
      typeof payload.exp !== 'number' ||
      typeof payload.iat !== 'number' ||
      payload.exp <= now ||
      payload.iat > now
    ) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

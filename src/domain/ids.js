import { randomBytes, randomUUID } from 'node:crypto';

// Excludes ambiguous characters such as 0/O and 1/I.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function newId() {
  return randomUUID();
}

export function newReference(length = 8) {
  if (!Number.isSafeInteger(length) || length < 1) {
    throw new TypeError('Reference length must be a positive integer');
  }

  // 256 is divisible by 32, so byte % 32 introduces no modulo bias.
  const bytes = randomBytes(length);
  let code = '';

  for (const byte of bytes) {
    code += ALPHABET[byte % ALPHABET.length];
  }

  return code;
}

// Backward compatibility for existing imports.
export const referenceCode = newReference;

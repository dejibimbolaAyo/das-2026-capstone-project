import { randomBytes, randomUUID } from 'node:crypto';

// No 0/O or 1/I, so codes are easier to read aloud.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function newId() {
  return randomUUID();
}

// Official Build 1 function name.
export function newReference(length = 8) {
  const bytes = randomBytes(length);
  let code = '';

  for (const byte of bytes) {
    code += ALPHABET[byte % ALPHABET.length];
  }

  return code;
}

// Keep the old name working for existing project files.
export const referenceCode = newReference;

import {
  randomBytes,
  scrypt,
  timingSafeEqual
} from 'node:crypto';

import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);

// Hash a password with a unique random salt
export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');

  const derivedKey = await scryptAsync(password, salt, 64);

  return `scrypt$${salt}$${derivedKey.toString('hex')}`;
}

// Verify a password against its stored hash
export async function verifyPassword(password, storedHash) {
  try {
    const [algorithm, salt, hash] = storedHash.split('$');

    if (algorithm !== 'scrypt' || !salt || !hash) {
      return false;
    }

    const storedKey = Buffer.from(hash, 'hex');

    if (storedKey.length !== 64) {
      return false;
    }

    const derivedKey = await scryptAsync(password, salt, 64);

    return timingSafeEqual(storedKey, derivedKey);
  } catch {
    return false;
  }
}


import { DomainError } from '../domain/errors.js';

export function createRateLimiter({
  limit = 10,
  windowMs = 60_000,
  now = Date.now,
} = {}) {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new TypeError('Rate limit must be a positive integer');
  }

  if (!Number.isFinite(windowMs) || windowMs < 1) {
    throw new TypeError('Rate-limit window must be positive');
  }

  const clients = new Map();

  return function checkRateLimit(key) {
    if (typeof key !== 'string' || key.trim() === '') {
      throw new TypeError('A client key is required');
    }

    const currentTime = now();
    const record = clients.get(key);

    if (!record || currentTime >= record.resetAt) {
      clients.set(key, {
        count: 1,
        resetAt: currentTime + windowMs,
      });
      return;
    }

    if (record.count >= limit) {
      throw new DomainError(
        'TOO_MANY_REQUESTS',
        'Too many requests. Please try again later.',
      );
    }

    record.count += 1;
  };
}

import { DomainError } from '../domain/errors.js';

export function createRateLimiter({ limit, windowMs }) {
  if (!Number.isInteger(limit) || limit < 1
    || !Number.isInteger(windowMs) || windowMs < 1) {
    throw new TypeError('Rate limit and window must be positive whole numbers');
  }

  const clients = new Map();
  let lastCleanup = 0;

  return function rateLimit(req) {
    const now = Date.now();
    if (now - lastCleanup >= windowMs) {
      for (const [ip, entry] of clients) {
        if (entry.resetAt <= now) clients.delete(ip);
      }
      lastCleanup = now;
    }

    const ip = req.socket?.remoteAddress ?? 'unknown';
    let entry = clients.get(ip);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      clients.set(ip, entry);
    }
    if (entry.count >= limit) {
      throw new DomainError('RATE_LIMITED', 'Too many attempts. Try again later.', {
        retryAfterMs: entry.resetAt - now,
      });
    }
    entry.count += 1;
  };
}

export default createRateLimiter;

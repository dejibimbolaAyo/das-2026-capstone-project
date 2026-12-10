// Build 9: a fixed-window rate limiter, kept in memory.
//
// Each key (here: the caller's IP address) may try `max` times in every window of
// `windowMs`. The next attempt is refused with RATE_LIMITED until the window
// ends. It stops someone guessing passwords or ticket codes at machine speed.
//
// Limits: the counters live in this one process and reset on restart. Behind a
// proxy, every caller would share the proxy's address; this app does not read
// X-Forwarded-For, because a caller can type any value into that header.

import { DomainError } from '../domain/errors.js';

export function createRateLimiter({ max, windowMs, now = Date.now }) {
  const windows = new Map(); // key -> { count, resetAt }

  return function attempt(key) {
    const time = now();
    // Forget finished windows, so the Map cannot grow forever.
    for (const [existing, window] of windows) {
      if (window.resetAt <= time) windows.delete(existing);
    }

    const window = windows.get(key) ?? { count: 0, resetAt: time + windowMs };
    window.count += 1;
    windows.set(key, window);

    if (window.count > max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((window.resetAt - time) / 1000));
      throw new DomainError('RATE_LIMITED', `Too many attempts. Try again in ${retryAfterSeconds} seconds.`, { retryAfterSeconds });
    }
  };
}

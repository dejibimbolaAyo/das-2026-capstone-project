// Limits how many attempts one client can make in a time window, so a password
// or a ticket code cannot be guessed by trying thousands of times.
//
// Counts live in memory, so they are per server process and reset on a restart.
// The window starts at a client's first attempt and ends `windowMs` later.

import { DomainError } from '../domain/errors.js';
import { systemClock } from './clock.js';

const SWEEP_ABOVE = 1000;

export function createRateLimiter({ limit, windowMs, clock = systemClock }) {
  const windows = new Map(); // key -> { count, resetAt }

  function sweep(now) {
    for (const [key, window] of windows) {
      if (window.resetAt <= now) windows.delete(key);
    }
  }

  return {
    // Counts one attempt for `key`, or throws RATE_LIMITED if the limit is used up.
    consume(key) {
      const now = clock.now().getTime();
      if (windows.size > SWEEP_ABOVE) sweep(now);

      let window = windows.get(key);
      if (!window || window.resetAt <= now) {
        window = { count: 0, resetAt: now + windowMs };
        windows.set(key, window);
      }
      if (window.count >= limit) {
        const retryAfterSeconds = Math.ceil((window.resetAt - now) / 1000);
        throw new DomainError('RATE_LIMITED', `Too many attempts. Try again in ${retryAfterSeconds} seconds.`, {
          retryAfterSeconds,
        });
      }
      window.count += 1;
    },
  };
}

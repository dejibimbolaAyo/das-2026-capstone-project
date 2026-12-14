
/**
 * Creates an injectable clock.
 *
 * Production uses the real current time.
 * Tests can supply a fixed time.
 */
export function createClock({ now = () => new Date() } = {}) {
  return () => new Date(now());
}

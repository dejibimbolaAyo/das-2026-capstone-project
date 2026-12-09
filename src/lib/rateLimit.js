export function createRateLimiter({ windowMs = 60 * 1000, limit = 10, now = () => Date.now() }) {
  const attempts = new Map();
  return {
    check(ip) {
      const key = String(ip || 'unknown');
      const current = now();
      const bucket = attempts.get(key);
      if (!bucket || bucket.resetAt <= current) {
        attempts.set(key, { count: 1, resetAt: current + windowMs });
        return true;
      }
      if (bucket.count >= limit) return false;
      bucket.count += 1;
      return true;
    },
  };
}

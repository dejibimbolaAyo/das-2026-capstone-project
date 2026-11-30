export function createRateLimiter({ limit, windowMs, now = Date.now }) {
  if (!Number.isSafeInteger(limit) || limit < 1 || !Number.isFinite(windowMs) || windowMs < 1) {
    throw new TypeError('Rate limit and window must be positive values');
  }

  const attempts = new Map();
  const maxTrackedKeys = 10_000;
  return {
    allow(key) {
      const currentTime = now();
      const current = attempts.get(key);
      if (!current || current.resetAt <= currentTime) {
        if (!current && attempts.size >= maxTrackedKeys) {
          for (const [trackedKey, entry] of attempts) {
            if (entry.resetAt <= currentTime) attempts.delete(trackedKey);
          }
          if (attempts.size >= maxTrackedKeys) attempts.delete(attempts.keys().next().value);
        }
        attempts.set(key, { count: 1, resetAt: currentTime + windowMs });
        return true;
      }
      if (current.count >= limit) return false;
      current.count += 1;
      return true;
    },
  };
}

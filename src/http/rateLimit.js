// A small in-memory token bucket. Each key gets `limit` requests per window,
// with tokens refilling smoothly over the full interval.
export function createRateLimiter({ limit = 20, windowMs = 60_000, now = Date.now } = {}) {
  if (!Number.isInteger(limit) || limit < 1 || !Number.isFinite(windowMs) || windowMs <= 0) {
    throw new TypeError('Rate limit and window must be positive');
  }
  const buckets = new Map();
  const refillPerMs = limit / windowMs;

  return (key) => {
    const currentTime = now();
    const bucket = buckets.get(key) ?? { tokens: limit, updatedAt: currentTime };
    bucket.tokens = Math.min(limit, bucket.tokens + Math.max(0, currentTime - bucket.updatedAt) * refillPerMs);
    bucket.updatedAt = currentTime;

    if (bucket.tokens >= 1) {
      bucket.tokens -= 1;
      buckets.set(key, bucket);
      return { allowed: true, retryAfter: 0 };
    }

    buckets.set(key, bucket);
    return { allowed: false, retryAfter: Math.max(1, Math.ceil((1 - bucket.tokens) / refillPerMs / 1000)) };
  };
}

export function createRateLimiter({
  limit = 10,
  windowMs = 60_000,
} = {}) {
  const attempts = new Map();

  return function isRateLimited(ip) {
    const now = Date.now();
    const record = attempts.get(ip);

    if (!record || now - record.startedAt >= windowMs) {
      attempts.set(ip, {
        startedAt: now,
        count: 1,
      });

      return false;
    }

    record.count += 1;

    return record.count > limit;
  };
}
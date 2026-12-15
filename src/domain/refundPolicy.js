const DAY_MS = 24 * 60 * 60 * 1000;

function timestamp(value, name) {
  const result = value instanceof Date ? value.getTime() : new Date(value).getTime();
  if (!Number.isFinite(result)) throw new TypeError(`${name} must be a valid date`);
  return result;
}

// Refund rules are pure and deterministic: callers supply both dates.
export function refundFor({ amountCents, eventStartsAt, now }) {
  if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
    throw new TypeError('amountCents must be a non-negative whole number');
  }
  const startsAtMs = timestamp(eventStartsAt, 'eventStartsAt');
  const nowMs = timestamp(now, 'now');
  const millisecondsUntilStart = startsAtMs - nowMs;
  const percent = amountCents === 0
    ? 0
    : millisecondsUntilStart >= 7 * DAY_MS
      ? 100
      : millisecondsUntilStart >= 2 * DAY_MS
        ? 50
        : 0;

  return {
    percent,
    amountCents: Math.min(amountCents, Math.floor((amountCents * percent) / 100)),
  };
}

// Build 8: time-based refund policy (pure function, easy to test at every boundary)
// - 7+ days (168h) before event: 100% refund
// - 24h to <7 days before event: 50% refund
// - <24h before event: 0% refund

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export function calculateRefund({ amountCents, eventStartsAt, now = new Date() }) {
  const startMs = new Date(eventStartsAt).getTime();
  const nowMs = new Date(now).getTime();
  const msUntilEvent = startMs - nowMs;

  if (msUntilEvent >= 7 * DAY_MS) {
    return { percent: 100, refundCents: amountCents, reason: '7+ days before event (100% refund)' };
  }
  if (msUntilEvent >= 1 * DAY_MS) {
    return { percent: 50, refundCents: Math.floor(amountCents / 2), reason: '24h–7 days before event (50% refund)' };
  }
  return { percent: 0, refundCents: 0, reason: 'Less than 24h before event (non-refundable)' };
}
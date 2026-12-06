import { DomainError } from './errors.js';
import { requireWholeNumber } from './validation.js';

const DAY_MS = 24 * 60 * 60 * 1000;

// Checked from the most generous tier down. A booking made exactly on a
// boundary gets the better tier.
const REFUND_TIERS = Object.freeze([
  Object.freeze({ minDays: 7, percent: 100 }),
  Object.freeze({ minDays: 2, percent: 50 }),
]);

export function calculateRefund({ amountCents, startsAt, now }) {
  requireWholeNumber(amountCents, 'amountCents', 0);
  const untilStartMs = new Date(startsAt).getTime() - new Date(now).getTime();
  if (untilStartMs <= 0) throw new DomainError('EVENT_STARTED', 'The event has already started');

  const tier = REFUND_TIERS.find(({ minDays }) => untilStartMs >= minDays * DAY_MS);
  const percent = tier?.percent ?? 0;
  return { percent, refundCents: Math.floor((amountCents * percent) / 100) };
}

// Build 10: how much money comes back when a paid booking is cancelled.
//
//   7 days or more before the start   100%
//   2 days or more                     50%
//   less than 2 days                    0%
//
// An exact boundary belongs to the better tier: exactly 7 days is 100%.
// Once the event has started, nothing can be cancelled.
//
// A pure function: the same input always gives the same answer, and it never
// reads the clock itself. The caller says what "now" is.

import { DomainError } from './errors.js';

const DAY = 24 * 60 * 60 * 1000;

export const REFUND_TIERS = Object.freeze([
  { minDays: 7, percent: 100 },
  { minDays: 2, percent: 50 },
  { minDays: 0, percent: 0 },
]);

export function calculateRefund({ amountCents, startsAt, now }) {
  const untilStart = new Date(startsAt).getTime() - new Date(now).getTime();
  if (Number.isNaN(untilStart)) throw new DomainError('VALIDATION', 'startsAt and now must be valid dates');
  if (untilStart <= 0) throw new DomainError('EVENT_STARTED', 'This event has already started');

  const { percent } = REFUND_TIERS.find((tier) => untilStart >= tier.minDays * DAY);
  // Money is whole cents. Round down, so we never refund more than we should.
  const refundCents = Math.floor((amountCents * percent) / 100);
  return { amountCents, percent, refundCents };
}

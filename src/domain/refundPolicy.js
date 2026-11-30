import { DomainError } from './errors.js';

export function calculateRefund({ amountCents, startsAt, now }) {
  const start = new Date(startsAt);
  const current = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(start.getTime()) || Number.isNaN(current.getTime())) {
    throw new DomainError('VALIDATION', 'Invalid refund date');
  }

  const millisecondsUntilStart = start.getTime() - current.getTime();
  if (millisecondsUntilStart < 0) {
    throw new DomainError('EVENT_STARTED', 'The event has already started');
  }

  const sevenDays = 7 * 24 * 60 * 60 * 1000;
  const twoDays = 2 * 24 * 60 * 60 * 1000;
  if (millisecondsUntilStart >= sevenDays) return Math.floor(amountCents);
  if (millisecondsUntilStart >= twoDays) return Math.floor(amountCents * 0.5);
  return 0;
}

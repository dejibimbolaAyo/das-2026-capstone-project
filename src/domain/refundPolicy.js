import { DomainError } from './errors.js';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;

export function calculateRefund({ amountCents, startsAt, now }) {
  if (!Number.isInteger(amountCents) || amountCents < 0) {
    throw new DomainError('VALIDATION', 'amountCents must be a whole number');
  }

  const startTime = new Date(startsAt).getTime();
  const nowTime = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (Number.isNaN(startTime) || Number.isNaN(nowTime)) {
    throw new DomainError('VALIDATION', 'Refund dates must be valid');
  }
  if (startTime <= nowTime) throw new DomainError('EVENT_STARTED', 'The event has already started');

  const untilStart = startTime - nowTime;
  if (untilStart >= SEVEN_DAYS_MS) return Math.floor(amountCents);
  if (untilStart >= TWO_DAYS_MS) return Math.floor(amountCents * 0.5);
  return 0;
}

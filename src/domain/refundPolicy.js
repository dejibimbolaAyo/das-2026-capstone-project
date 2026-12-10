
import { DomainError } from './errors.js';

const DAY_IN_MS = 24 * 60 * 60 * 1000;

export function calculateRefund({ amountCents, startsAt, now }) {
  if (!Number.isInteger(amountCents) || amountCents < 0) {
    throw new DomainError(
      'VALIDATION',
      'amountCents must be a non-negative whole number'
    );
  }

  const eventStart = new Date(startsAt).getTime();
  const currentTime = new Date(now).getTime();

  if (!Number.isFinite(eventStart) || !Number.isFinite(currentTime)) {
    throw new DomainError('VALIDATION', 'Invalid date supplied');
  }

  const timeUntilEvent = eventStart - currentTime;

  if (timeUntilEvent <= 0) {
    throw new DomainError(
      'EVENT_STARTED',
      'A booking cannot be cancelled after the event has started'
    );
  }

  let percentage;

  if (timeUntilEvent >= 7 * DAY_IN_MS) {
    percentage = 100;
  } else if (timeUntilEvent >= 2 * DAY_IN_MS) {
    percentage = 50;
  } else {
    percentage = 0;
  }

  return {
    percentage,
    refundCents: Math.floor(amountCents * percentage / 100),
  };
}

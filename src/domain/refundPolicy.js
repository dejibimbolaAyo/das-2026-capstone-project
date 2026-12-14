
import { DomainError } from './errors.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export function calculateRefund({ amountCents, startsAt, now }) {
  if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
    throw new DomainError('VALIDATION', 'Refund amount must be a non-negative whole number');
  }

  const eventTime = new Date(startsAt).getTime();
  const currentTime = new Date(now).getTime();

  if (!Number.isFinite(eventTime) || !Number.isFinite(currentTime)) {
    throw new DomainError('VALIDATION', 'Event date and current time must be valid');
  }

  const timeRemaining = eventTime - currentTime;

  if (timeRemaining <= 0) {
    throw new DomainError('EVENT_STARTED', 'This event has already started');
  }

  let refundPercentage;

  if (timeRemaining >= 7 * DAY_MS) {
    refundPercentage = 100;
  } else if (timeRemaining >= 2 * DAY_MS) {
    refundPercentage = 50;
  } else {
    refundPercentage = 0;
  }

  const refundCents = Math.floor(
    (amountCents * refundPercentage) / 100
  );

  return {
    refundCents,
    refundPercentage,
    retainedCents: amountCents - refundCents,
  };
}

import { DomainError } from './errors.js';

const DAY_MS = 24 * 60 * 60 * 1000;

function toTimestamp(value) {
  const timestamp = new Date(value).getTime();

  if (!Number.isFinite(timestamp)) {
    throw new DomainError(
      'INVALID_REFUND_INPUT',
      'A valid event start time and current time are required.'
    );
  }

  return timestamp;
}

export function calculateRefund({ amountCents, startsAt, now }) {
  if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
    throw new DomainError(
      'INVALID_REFUND_INPUT',
      'Refund amount must be a non-negative whole number of cents.'
    );
  }

  const startTime = toTimestamp(startsAt);
  const currentTime = toTimestamp(now);

  if (startTime <= currentTime) {
    throw new DomainError(
      'EVENT_STARTED',
      'This event has already started.'
    );
  }

  const timeUntilEvent = startTime - currentTime;

  if (timeUntilEvent >= 7 * DAY_MS) {
    return amountCents;
  }

  if (timeUntilEvent >= 2 * DAY_MS) {
    return Math.floor(amountCents * 0.5);
  }

  return 0;
}
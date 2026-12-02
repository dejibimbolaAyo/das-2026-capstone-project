
import { DomainError } from './errors.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Calculates the refund amount for a paid booking.
 *
 * @param {object} input
 * @param {number} input.amountCents - Original booking amount in cents.
 * @param {string|Date} input.eventStartsAt - Event start date.
 * @param {Date} [input.now] - Current time (injectable for testing).
 * @returns {{ refundCents: number, percentage: number }}
 */
export function calculateRefund({
  amountCents,
  eventStartsAt,
  now = new Date(),
}) {
  if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
    throw new DomainError(
      'INVALID_AMOUNT',
      'Refund amount must be a non-negative integer in cents',
    );
  }

  const eventTime = new Date(eventStartsAt).getTime();
  const currentTime = new Date(now).getTime();

  if (!Number.isFinite(eventTime) || !Number.isFinite(currentTime)) {
    throw new DomainError('INVALID_DATE', 'A valid event date and current time are required');
  }

  if (currentTime >= eventTime) {
    throw new DomainError('EVENT_STARTED', 'Cannot refund a booking after the event has started');
  }

  const daysRemaining = (eventTime - currentTime) / DAY_MS;

  let percentage;

  if (daysRemaining >= 7) {
    percentage = 100;
  } else if (daysRemaining >= 2) {
    percentage = 50;
  } else {
    percentage = 0;
  }

  return {
    refundCents: Math.floor((amountCents * percentage) / 100),
    percentage,
  };
}

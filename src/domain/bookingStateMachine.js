
import { DomainError } from './errors.js';

export const BOOKING_STATES = Object.freeze([
  'pending',
  'paid',
  'cancelled',
  'refunded',
  'checked_in',
]);

export const BOOKING_TRANSITIONS = Object.freeze({
  pending: ['paid', 'cancelled'],
  paid: ['checked_in', 'refunded', 'cancelled'],
  cancelled: [],
  refunded: [],
  checked_in: [],
});

export function canTransition(from, to) {
  return BOOKING_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertTransition(from, to) {
  if (!canTransition(from, to)) {
    throw new DomainError(
      'INVALID_TRANSITION',
      `Cannot change booking from ${from} to ${to}`,
      { from, to }
    );
  }
}

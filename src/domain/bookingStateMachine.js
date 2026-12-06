// Build 3: the booking life cycle as DATA, not as scattered if-statements.
// Every state lists the states it may move to. A state with no moves is final.

import { DomainError } from './errors.js';

export const BOOKING_TRANSITIONS = Object.freeze({
  pending: Object.freeze(['paid', 'cancelled']),
  paid: Object.freeze(['checked_in', 'refunded', 'cancelled']),
  cancelled: Object.freeze([]),
  refunded: Object.freeze([]),
  checked_in: Object.freeze([]),
});

export const BOOKING_STATES = Object.freeze(Object.keys(BOOKING_TRANSITIONS));

export function isBookingState(state) {
  return Object.hasOwn(BOOKING_TRANSITIONS, state);
}

export function nextStates(from) {
  if (!isBookingState(from)) {
    throw new DomainError('VALIDATION', `Unknown booking state: ${String(from)}`);
  }
  return BOOKING_TRANSITIONS[from];
}

export function isFinalState(state) {
  return nextStates(state).length === 0;
}

// true or false. Never throws for a known pair, and says false for unknown names.
export function canTransition(from, to) {
  return isBookingState(from) && isBookingState(to) && BOOKING_TRANSITIONS[from].includes(to);
}

// Throws INVALID_TRANSITION for any move that is not allowed.
export function assertTransition(from, to) {
  if (!canTransition(from, to)) {
    throw new DomainError('INVALID_TRANSITION', `A ${from} booking cannot become ${to}`, { from, to });
  }
}
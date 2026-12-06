import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BOOKING_STATES,
  canTransition,
  assertTransition,
  nextStates,
  isFinalState,
} from '../src/domain/bookingStateMachine.js';
import { DomainError } from '../src/domain/errors.js';

const ALLOWED = [
  ['pending', 'paid'],
  ['pending', 'cancelled'],
  ['paid', 'checked_in'],
  ['paid', 'refunded'],
  ['paid', 'cancelled'],
];

const isAllowed = (from, to) => ALLOWED.some(([a, b]) => a === from && b === to);

test('there are exactly five states', () => {
  assert.deepEqual([...BOOKING_STATES].sort(), ['cancelled', 'checked_in', 'paid', 'pending', 'refunded']);
});

for (const [from, to] of ALLOWED) {
  test(`allowed: ${from} -> ${to}`, () => {
    assert.equal(canTransition(from, to), true);
    assert.doesNotThrow(() => assertTransition(from, to));
  });
}

// Every one of the other 20 moves (5 x 5 minus the 5 allowed) must be refused.
for (const from of BOOKING_STATES) {
  for (const to of BOOKING_STATES) {
    if (isAllowed(from, to)) continue;
    test(`refused: ${from} -> ${to}`, () => {
      assert.equal(canTransition(from, to), false);
      assert.throws(
        () => assertTransition(from, to),
        (error) => error instanceof DomainError && error.code === 'INVALID_TRANSITION',
      );
    });
  }
}

test('paying a cancelled booking is refused with INVALID_TRANSITION', () => {
  assert.throws(
    () => assertTransition('cancelled', 'paid'),
    (error) => error.code === 'INVALID_TRANSITION' && /cancelled/.test(error.message),
  );
});

test('cancelled, refunded and checked_in are final', () => {
  for (const state of ['cancelled', 'refunded', 'checked_in']) {
    assert.equal(isFinalState(state), true);
    assert.deepEqual(nextStates(state), []);
  }
  assert.equal(isFinalState('pending'), false);
  assert.equal(isFinalState('paid'), false);
});

test('unknown state names are refused', () => {
  assert.equal(canTransition('pending', 'teleported'), false);
  assert.equal(canTransition('teleported', 'paid'), false);
  assert.equal(canTransition('toString', 'paid'), false);
  assert.throws(() => assertTransition('pending', 'teleported'), (e) => e.code === 'INVALID_TRANSITION');
  assert.throws(() => nextStates('teleported'), (e) => e.code === 'VALIDATION');
});

test('the transition table cannot be changed from outside', () => {
  assert.throws(() => {
    'use strict';
    nextStates('pending').push('refunded');
  }, TypeError);
  assert.equal(canTransition('pending', 'refunded'), false);
});
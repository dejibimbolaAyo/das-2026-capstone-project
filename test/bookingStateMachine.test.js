
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  BOOKING_STATES,
  canTransition,
  assertTransition,
} from '../src/domain/bookingStateMachine.js';

describe('Booking state machine', () => {
  it('defines all five booking states', () => {
    assert.deepEqual(BOOKING_STATES, [
      'pending',
      'paid',
      'cancelled',
      'refunded',
      'checked_in',
    ]);
  });

  it('allows every permitted transition', () => {
    const allowed = [
      ['pending', 'paid'],
      ['pending', 'cancelled'],
      ['paid', 'checked_in'],
      ['paid', 'refunded'],
      ['paid', 'cancelled'],
    ];

    for (const [from, to] of allowed) {
      assert.equal(canTransition(from, to), true);
      assert.doesNotThrow(() => assertTransition(from, to));
    }
  });

  it('rejects every forbidden transition', () => {
    for (const from of BOOKING_STATES) {
      for (const to of BOOKING_STATES) {
        if (!canTransition(from, to)) {
          assert.throws(
            () => assertTransition(from, to),
            (error) => error.code === 'INVALID_TRANSITION'
          );
        }
      }
    }
  });

  it('rejects unknown booking states', () => {
    assert.equal(canTransition('unknown', 'paid'), false);
    assert.throws(
      () => assertTransition('unknown', 'paid'),
      (error) => error.code === 'INVALID_TRANSITION'
    );
  });
});

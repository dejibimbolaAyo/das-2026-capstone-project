import test from 'node:test';
import assert from 'node:assert/strict';

import { calculateRefund } from '../src/domain/refundPolicy.js';
import { DomainError } from '../src/domain/errors.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const now = new Date('2026-12-01T12:00:00.000Z');

function eventStartingIn(milliseconds) {
  return new Date(now.getTime() + milliseconds);
}

test('refunds 100% when the event is exactly 7 days away', () => {
  assert.equal(
    calculateRefund({
      amountCents: 10000,
      startsAt: eventStartingIn(7 * DAY_MS),
      now,
    }),
    10000
  );
});

test('refunds 50% when the event is 6 days and 23 hours away', () => {
  assert.equal(
    calculateRefund({
      amountCents: 10000,
      startsAt: eventStartingIn(7 * DAY_MS - 60 * 60 * 1000),
      now,
    }),
    5000
  );
});

test('refunds 50% when the event is exactly 2 days away', () => {
  assert.equal(
    calculateRefund({
      amountCents: 10000,
      startsAt: eventStartingIn(2 * DAY_MS),
      now,
    }),
    5000
  );
});

test('refunds nothing when the event is 1 day and 23 hours away', () => {
  assert.equal(
    calculateRefund({
      amountCents: 10000,
      startsAt: eventStartingIn(2 * DAY_MS - 60 * 60 * 1000),
      now,
    }),
    0
  );
});

test('throws EVENT_STARTED when the event has already started', () => {
  assert.throws(
    () => calculateRefund({
      amountCents: 10000,
      startsAt: new Date(now.getTime() - 1000),
      now,
    }),
    (error) => {
      assert.ok(error instanceof DomainError);
      assert.equal(error.code, 'EVENT_STARTED');
      return true;
    }
  );
});

test('rounds a 50% refund down to whole cents', () => {
  assert.equal(
    calculateRefund({
      amountCents: 1001,
      startsAt: eventStartingIn(3 * DAY_MS),
      now,
    }),
    500
  );
});
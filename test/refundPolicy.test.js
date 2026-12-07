
import test from 'node:test';
import assert from 'node:assert/strict';

import { calculateRefund } from '../src/domain/refundPolicy.js';

const now = new Date('2026-12-04T10:00:00.000Z');

function eventAfter(days) {
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
}

test('refund is 100% when event is exactly 7 days away', () => {
  const result = calculateRefund({
    amountCents: 10001,
    eventStartsAt: eventAfter(7),
    now,
  });

  assert.deepEqual(result, {
    refundCents: 10001,
    percentage: 100,
  });
});

test('refund is 50% when event is 6 days and 23 hours away', () => {
  const result = calculateRefund({
    amountCents: 10001,
    eventStartsAt: eventAfter(7 - 1 / 24),
    now,
  });
  assert.deepEqual(result, { refundCents: 5000, percentage: 50 });
});

test('refund is 50% when event is exactly 2 days away', () => {
  const result = calculateRefund({
    amountCents: 10001,
    eventStartsAt: eventAfter(2),
    now,
  });

  assert.deepEqual(result, {
    refundCents: 5000,
    percentage: 50,
  });
});

test('refund is 0% when event is 1 day and 23 hours away', () => {
  const result = calculateRefund({
    amountCents: 10000,
    eventStartsAt: eventAfter(2 - 1 / 24),
    now,
  });
  assert.deepEqual(result, { refundCents: 0, percentage: 0 });
});

test('refund is 0% when event is less than 2 days away', () => {
  const result = calculateRefund({
    amountCents: 10000,
    eventStartsAt: eventAfter(1),
    now,
  });

  assert.deepEqual(result, {
    refundCents: 0,
    percentage: 0,
  });
});

test('refund is rounded down to whole cents', () => {
  const result = calculateRefund({
    amountCents: 999,
    eventStartsAt: eventAfter(3),
    now,
  });

  assert.equal(result.refundCents, 499);
});

test('refund is rejected when event has started', () => {
  assert.throws(
    () => calculateRefund({
      amountCents: 10000,
      eventStartsAt: now,
      now,
    }),
    { code: 'EVENT_STARTED' },
  );
});

test('invalid refund amount is rejected', () => {
  assert.throws(
    () => calculateRefund({
      amountCents: -100,
      eventStartsAt: eventAfter(7),
      now,
    }),
    { code: 'INVALID_AMOUNT' },
  );
});

test('invalid event date is rejected', () => {
  assert.throws(
    () => calculateRefund({
      amountCents: 10000,
      eventStartsAt: 'not-a-date',
      now,
    }),
    { code: 'INVALID_DATE' },
  );
});


import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculateRefund } from '../src/domain/refundPolicy.js';
import { createClock } from '../src/lib/clock.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date('2027-01-01T12:00:00.000Z');

function refundAt(daysBeforeEvent, amountCents = 10000) {
  const startsAt = new Date(NOW.getTime() + daysBeforeEvent * DAY_MS);

  return calculateRefund({
    amountCents,
    startsAt,
    now: NOW,
  });
}

describe('refund policy', () => {
  it('gives a 100% refund exactly 7 days before the event', () => {
    assert.deepEqual(refundAt(7), {
      refundCents: 10000,
      refundPercentage: 100,
      retainedCents: 0,
    });
  });

  it('gives a 50% refund at 6 days and 23 hours', () => {
    assert.deepEqual(refundAt(6 + 23 / 24), {
      refundCents: 5000,
      refundPercentage: 50,
      retainedCents: 5000,
    });
  });

  it('gives a 50% refund exactly 2 days before the event', () => {
    assert.deepEqual(refundAt(2), {
      refundCents: 5000,
      refundPercentage: 50,
      retainedCents: 5000,
    });
  });

  it('gives a 0% refund at 1 day and 23 hours', () => {
    assert.deepEqual(refundAt(1 + 23 / 24), {
      refundCents: 0,
      refundPercentage: 0,
      retainedCents: 10000,
    });
  });

  it('rounds down to whole cents', () => {
    assert.equal(refundAt(6, 101).refundCents, 50);
  });

  it('rejects cancellation after the event has started', () => {
    assert.throws(
      () => refundAt(0),
      { code: 'EVENT_STARTED' },
    );
  });

  it('rejects an invalid amount', () => {
    assert.throws(
      () => calculateRefund({
        amountCents: 10.5,
        startsAt: '2027-01-08T12:00:00.000Z',
        now: NOW,
      }),
      { code: 'VALIDATION' },
    );
  });
});

describe('injectable clock', () => {
  it('returns the supplied time instead of the real current time', () => {
    const fixedTime = new Date('2027-01-01T12:00:00.000Z');
    const clock = createClock({ now: () => fixedTime });

    assert.equal(clock().toISOString(), fixedTime.toISOString());
  });

  it('returns a separate Date object each time', () => {
    const clock = createClock({ now: () => NOW });

    const first = clock();
    first.setFullYear(2030);

    assert.equal(clock().toISOString(), NOW.toISOString());
  });
});

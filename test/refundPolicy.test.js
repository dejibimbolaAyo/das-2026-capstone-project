import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculateRefund } from '../src/domain/refundPolicy.js';

const STARTS_AT = '2026-07-01T18:00:00.000Z';
const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

const refundAt = (msBeforeStart, amountCents = 500000) =>
  calculateRefund({ amountCents, startsAt: STARTS_AT, now: new Date(Date.parse(STARTS_AT) - msBeforeStart) });

describe('refund policy', () => {
  it('refunds everything at 7 days or more, including exactly 7 days', () => {
    assert.deepEqual(refundAt(10 * DAY_MS), { percent: 100, refundCents: 500000 });
    assert.deepEqual(refundAt(7 * DAY_MS), { percent: 100, refundCents: 500000 });
  });

  it('refunds half just under 7 days, and at exactly 2 days', () => {
    assert.deepEqual(refundAt(7 * DAY_MS - MINUTE_MS), { percent: 50, refundCents: 250000 });
    assert.deepEqual(refundAt(3 * DAY_MS), { percent: 50, refundCents: 250000 });
    assert.deepEqual(refundAt(2 * DAY_MS), { percent: 50, refundCents: 250000 });
  });

  it('refunds nothing just under 2 days, and at 1 day', () => {
    assert.deepEqual(refundAt(2 * DAY_MS - MINUTE_MS), { percent: 0, refundCents: 0 });
    assert.deepEqual(refundAt(DAY_MS), { percent: 0, refundCents: 0 });
  });

  it('still allows a cancel one second before the start, with no refund', () => {
    assert.deepEqual(refundAt(1000), { percent: 0, refundCents: 0 });
  });

  it('rejects a cancel at or after the start with EVENT_STARTED', () => {
    for (const msBeforeStart of [0, -DAY_MS]) {
      assert.throws(() => refundAt(msBeforeStart), { code: 'EVENT_STARTED' });
    }
  });

  it('rounds half of an odd amount down to a whole cent', () => {
    assert.equal(refundAt(3 * DAY_MS, 333).refundCents, 166);
    assert.equal(refundAt(3 * DAY_MS, 1).refundCents, 0);
  });

  it('refuses an amount that is not whole cents', () => {
    assert.throws(() => refundAt(10 * DAY_MS, 10.5), { code: 'VALIDATION' });
  });
});

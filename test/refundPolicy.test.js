// Build 10: every refund boundary. The policy is a pure function, so each test
// is one line of input and one line of answer. No server, no database, no clock.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DomainError } from '../src/domain/errors.js';
import { calculateRefund } from '../src/domain/refundPolicy.js';

const START = '2026-12-10T18:00:00Z';
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const before = (ms) => new Date(new Date(START).getTime() - ms).toISOString();
const refund = (ms, amountCents = 10000) => calculateRefund({ amountCents, startsAt: START, now: before(ms) });

describe('refund policy', () => {
  it('7 days or more: 100%', () => {
    assert.deepEqual(refund(10 * DAY), { amountCents: 10000, percent: 100, refundCents: 10000 });
  });
  it('exactly 7 days is 100% (a boundary belongs to the better tier)', () => {
    assert.equal(refund(7 * DAY).percent, 100);
  });
  it('6 days 23 hours is 50%', () => {
    assert.equal(refund(7 * DAY - HOUR).percent, 50);
  });
  it('exactly 2 days is 50%', () => {
    assert.equal(refund(2 * DAY).percent, 50);
  });
  it('1 day 23 hours is 0%', () => {
    const result = refund(2 * DAY - HOUR);
    assert.equal(result.percent, 0);
    assert.equal(result.refundCents, 0);
  });
  it('one second before the start is 0%, not an error', () => {
    assert.equal(refund(1000).percent, 0);
  });
  it('an event that has started cannot be refunded', () => {
    assert.throws(() => refund(0), (error) => error instanceof DomainError && error.code === 'EVENT_STARTED');
    assert.throws(() => refund(-DAY), { code: 'EVENT_STARTED' });
  });
  it('money is whole cents: 50% of 10001 rounds down to 5000', () => {
    const result = refund(3 * DAY, 10001);
    assert.equal(result.refundCents, 5000);
    assert.ok(Number.isInteger(result.refundCents));
  });
  it('refunds are never more than what was paid', () => {
    for (const days of [0.5, 1, 2, 3, 7, 30]) {
      const { refundCents } = refund(days * DAY, 12345);
      assert.ok(refundCents >= 0 && refundCents <= 12345);
    }
  });
});

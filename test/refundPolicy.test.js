import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateRefund } from '../src/domain/refundPolicy.js';

const now = new Date('2026-01-01T12:00:00.000Z');

test('refund policy uses exact boundaries', () => {
  assert.equal(calculateRefund({
    amountCents: 10001,
    startsAt: '2026-01-08T12:00:00.000Z',
    now,
  }), 10001);
  assert.equal(calculateRefund({
    amountCents: 10001,
    startsAt: '2026-01-03T12:00:00.000Z',
    now,
  }), 5000);
  assert.equal(calculateRefund({
    amountCents: 10001,
    startsAt: '2026-01-03T11:59:59.999Z',
    now,
  }), 0);
  assert.equal(calculateRefund({
    amountCents: 10001,
    startsAt: '2026-01-02T12:00:00.000Z',
    now,
  }), 0);
});

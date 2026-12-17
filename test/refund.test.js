import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { refundFor } from '../src/domain/refundPolicy.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const startsAt = new Date('2027-01-20T12:00:00.000Z');
const atOffset = (millisecondsBeforeStart) => new Date(startsAt.getTime() - millisecondsBeforeStart);

describe('refund policy boundaries', () => {
  it('refunds 100% exactly seven days before the event', () => {
    assert.deepEqual(refundFor({ amountCents: 101, eventStartsAt: startsAt, now: atOffset(7 * DAY_MS) }), {
      percent: 100,
      amountCents: 101,
    });
  });

  it('refunds 50% one second after the seven-day boundary, rounded down to whole cents', () => {
    assert.deepEqual(refundFor({ amountCents: 101, eventStartsAt: startsAt, now: atOffset(7 * DAY_MS - 1000) }), {
      percent: 50,
      amountCents: 50,
    });
  });

  it('refunds 50% exactly 48 hours before the event', () => {
    assert.deepEqual(refundFor({ amountCents: 101, eventStartsAt: startsAt, now: atOffset(48 * 60 * 60 * 1000) }), {
      percent: 50,
      amountCents: 50,
    });
  });

  it('refunds nothing one second after the 48-hour boundary', () => {
    assert.deepEqual(refundFor({ amountCents: 101, eventStartsAt: startsAt, now: atOffset(48 * 60 * 60 * 1000 - 1000) }), {
      percent: 0,
      amountCents: 0,
    });
  });

  it('never refunds a free booking', () => {
    assert.deepEqual(refundFor({ amountCents: 0, eventStartsAt: startsAt, now: atOffset(10 * DAY_MS) }), {
      percent: 0,
      amountCents: 0,
    });
  });
});

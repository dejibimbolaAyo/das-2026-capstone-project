// Build 11 follow-up (from a black-box test report): events cannot be created in
// the past, a started event cannot be booked and is not listed, and free-text
// fields have a length limit. Each suite runs against both repositories.

import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DAY } from '../src/lib/clock.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { MAX_LENGTHS, hasStarted, requireFutureDate } from '../src/domain/validation.js';
import { createShop } from './helpers/shop.js';

const expectCode = (code) => (error) => {
  assert.equal(error.code, code, `expected ${code}, got ${error.code}: ${error.message}`);
  return true;
};

describe('requireFutureDate and hasStarted (plain rules)', () => {
  const now = new Date('2026-11-01T09:00:00Z');
  it('accepts a later date and refuses now and earlier', () => {
    assert.equal(requireFutureDate('2026-11-02T09:00:00Z', 'startsAt', now), '2026-11-02T09:00:00.000Z');
    assert.throws(() => requireFutureDate('2026-11-01T09:00:00Z', 'startsAt', now), expectCode('VALIDATION'));
    assert.throws(() => requireFutureDate('2026-10-31', 'startsAt', now), expectCode('VALIDATION'));
  });
  it('an event has started once its start time is reached', () => {
    assert.equal(hasStarted({ startsAt: '2026-11-01T09:00:00Z' }, now), true);
    assert.equal(hasStarted({ startsAt: '2026-11-01T09:00:01Z' }, now), false);
  });
});

for (const [name, makeRepository] of Object.entries({ memory: createMemoryRepository, sqlite: createSqliteRepository })) {
  describe(`event timing and length limits (${name} repository)`, () => {
    let shop;
    const input = (over = {}) => ({ title: 'Gala', city: 'Lagos', startsAt: new Date(shop.clock().getTime() + 5 * DAY).toISOString(), ...over });

    beforeEach(() => {
      shop = createShop(makeRepository());
    });

    it('refuses to create an event that starts in the past', async () => {
      const yesterday = new Date(shop.clock().getTime() - DAY).toISOString();
      await assert.rejects(shop.events.createEvent('org-1', input({ startsAt: yesterday })), expectCode('VALIDATION'));
    });

    it('refuses to move an event into the past, but lets the title of a started event change', async () => {
      const tier = await shop.makeTier({ startsInDays: 2 });
      const yesterday = new Date(shop.clock().getTime() - DAY).toISOString();
      await assert.rejects(shop.events.updateEvent('org-1', tier.eventId, { startsAt: yesterday }), expectCode('VALIDATION'));
      shop.clock.advance(3 * DAY);
      const renamed = await shop.events.updateEvent('org-1', tier.eventId, { title: 'Gala (done)' });
      assert.equal(renamed.title, 'Gala (done)');
    });

    it('refuses to book once the event has started, and nothing is held', async () => {
      const tier = await shop.makeTier({ startsInDays: 2, capacity: 3 });
      shop.clock.advance(3 * DAY);
      await assert.rejects(shop.bookings.book('ada', { tierId: tier.id, quantity: 1 }), expectCode('EVENT_STARTED'));
      assert.equal(await shop.sold(tier), 0);
    });

    it('refuses to join the waitlist once the event has started', async () => {
      const tier = await shop.makeTier({ startsInDays: 2, capacity: 1 });
      await shop.paidBooking('ada', tier, 1);
      shop.clock.advance(3 * DAY);
      await assert.rejects(shop.waitlist.join('bola', tier.id, { quantity: 1 }), expectCode('EVENT_STARTED'));
    });

    it('the public list leaves out started events; the organizer still sees them', async () => {
      const soon = await shop.makeTier({ startsInDays: 2 });
      await shop.makeTier({ startsInDays: 20 });
      assert.equal((await shop.events.searchPublishedEvents()).length, 2);
      shop.clock.advance(3 * DAY);
      const listed = await shop.events.searchPublishedEvents();
      assert.equal(listed.length, 1);
      assert.notEqual(listed[0].id, soon.eventId);
      assert.equal((await shop.events.listOwnEvents('org-1')).length, 2);
    });

    it('limits title, city, venue and tier name length', async () => {
      const tooLong = (n) => 'x'.repeat(n + 1);
      await assert.rejects(shop.events.createEvent('org-1', input({ title: tooLong(MAX_LENGTHS.title) })), expectCode('VALIDATION'));
      await assert.rejects(shop.events.createEvent('org-1', input({ city: tooLong(MAX_LENGTHS.city) })), expectCode('VALIDATION'));
      await assert.rejects(shop.events.createEvent('org-1', input({ venue: tooLong(MAX_LENGTHS.venue) })), expectCode('VALIDATION'));
      const ok = await shop.events.createEvent('org-1', input({ title: 'x'.repeat(MAX_LENGTHS.title) }));
      await assert.rejects(shop.events.addTier('org-1', ok.id, { name: tooLong(MAX_LENGTHS.name), priceCents: 0, capacity: 1 }), expectCode('VALIDATION'));
      await assert.rejects(shop.events.updateEvent('org-1', ok.id, { title: tooLong(MAX_LENGTHS.title) }), expectCode('VALIDATION'));
    });
  });
}

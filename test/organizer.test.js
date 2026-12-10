// Build 11: organizers edit their events and tiers, and see bookings for their
// own events only. Each suite runs against both repositories.

import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createTicketingServer } from '../src/server.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createShop } from './helpers/shop.js';

const expectCode = (code) => (error) => {
  assert.equal(error.code, code, `expected ${code}, got ${error.code}: ${error.message}`);
  return true;
};

for (const [name, makeRepository] of Object.entries({ memory: createMemoryRepository, sqlite: createSqliteRepository })) {
  describe(`organizer editing and bookings (${name} repository)`, () => {
    let shop;
    let tier;

    beforeEach(async () => {
      shop = createShop(makeRepository());
      tier = await shop.makeTier({ capacity: 3, priceCents: 10000 });
    });

    it('edits only the fields sent and leaves status alone', async () => {
      const updated = await shop.events.updateEvent('org-1', tier.eventId, { title: '  New title  ', status: 'draft' });
      assert.equal(updated.title, 'New title');
      assert.equal(updated.city, 'Lagos');
      assert.equal(updated.status, 'published');
    });

    it('rejects a blank title, a bad date, and edits by another organizer', async () => {
      await assert.rejects(shop.events.updateEvent('org-1', tier.eventId, { title: '  ' }), expectCode('VALIDATION'));
      await assert.rejects(shop.events.updateEvent('org-1', tier.eventId, { startsAt: 'soon' }), expectCode('VALIDATION'));
      await assert.rejects(shop.events.updateEvent('org-2', tier.eventId, { title: 'Mine now' }), expectCode('FORBIDDEN'));
      await assert.rejects(shop.events.updateEvent('org-1', 'nope', { title: 'x' }), expectCode('NOT_FOUND'));
    });

    it('edits a tier name and price; money stays whole cents', async () => {
      const updated = await shop.events.updateTier('org-1', tier.eventId, tier.id, { name: 'VIP', priceCents: 25000 });
      assert.equal(updated.name, 'VIP');
      assert.equal(updated.priceCents, 25000);
      await assert.rejects(shop.events.updateTier('org-1', tier.eventId, tier.id, { priceCents: 99.5 }), expectCode('VALIDATION'));
    });

    it('a new price applies to new bookings only', async () => {
      const before = await shop.paidBooking('ada', tier, 1);
      await shop.events.updateTier('org-1', tier.eventId, tier.id, { priceCents: 50000 });
      const after = await shop.bookings.book('bola', { tierId: tier.id, quantity: 1 });
      assert.equal(before.amountCents, 10000);
      assert.equal(after.amountCents, 50000);
      assert.equal((await shop.bookings.getBooking('ada', before.reference)).amountCents, 10000);
    });

    it('capacity cannot drop below what is sold, and sold is never changed by an edit', async () => {
      await shop.paidBooking('ada', tier, 2);
      await assert.rejects(shop.events.updateTier('org-1', tier.eventId, tier.id, { capacity: 1 }), expectCode('TIER_BELOW_SOLD'));
      const ok = await shop.events.updateTier('org-1', tier.eventId, tier.id, { capacity: 2 });
      assert.equal(ok.capacity, 2);
      assert.equal(await shop.sold(tier), 2);
    });

    it('a pending hold counts as sold for that rule', async () => {
      await shop.bookings.book('ada', { tierId: tier.id, quantity: 3 });
      await assert.rejects(shop.events.updateTier('org-1', tier.eventId, tier.id, { capacity: 2 }), expectCode('TIER_BELOW_SOLD'));
    });

    it('raising capacity offers the new seats to the waitlist', async () => {
      await shop.paidBooking('ada', tier, 3);
      await shop.waitlist.join('bola', tier.id, { quantity: 2 });
      await shop.events.updateTier('org-1', tier.eventId, tier.id, { capacity: 5 });
      const [entry] = await shop.waitlist.listMine('bola');
      assert.equal(entry.status, 'offered');
      assert.equal(await shop.sold(tier), 5);
    });

    it('a tier is edited only through its own event, and only by its organizer', async () => {
      const other = await shop.events.createEvent('org-1', { title: 'Other', city: 'Abuja', startsAt: '2027-03-01T10:00:00Z' });
      await assert.rejects(shop.events.updateTier('org-1', other.id, tier.id, { name: 'x' }), expectCode('NOT_FOUND'));
      await assert.rejects(shop.events.updateTier('org-2', tier.eventId, tier.id, { name: 'x' }), expectCode('FORBIDDEN'));
    });

    it('lists bookings for the own event with names, a money summary and paging', async () => {
      await shop.repository.insertUser({ id: 'ada', name: 'Ada Obi', email: 'ada@example.com', role: 'attendee', passwordHash: 'x' });
      await shop.paidBooking('ada', tier, 1);
      await shop.bookings.book('ada', { tierId: tier.id, quantity: 1 });
      const page = await shop.events.listEventBookings('org-1', tier.eventId);
      assert.equal(page.total, 2);
      assert.equal(page.bookings[0].attendeeName, 'Ada Obi');
      assert.equal(page.bookings[0].tierName, 'General');
      assert.deepEqual(page.summary, { ticketsSold: 1, revenueCents: 10000, checkedIn: 0 });
      for (const booking of page.bookings) {
        assert.equal(booking.userId, undefined);
        assert.equal(booking.chargeId, undefined);
      }
      const second = await shop.events.listEventBookings('org-1', tier.eventId, { limit: 1, offset: 1 });
      assert.equal(second.bookings.length, 1);
      assert.equal(second.total, 2);
    });

    it("another organizer cannot see this event's bookings", async () => {
      await assert.rejects(shop.events.listEventBookings('org-2', tier.eventId), expectCode('FORBIDDEN'));
      await assert.rejects(shop.events.listEventBookings('org-1', 'nope'), expectCode('NOT_FOUND'));
    });
  });

  describe(`organizer routes over HTTP (${name} repository)`, () => {
    let server;
    let baseUrl;

    beforeEach(async () => {
      server = createTicketingServer({ repository: makeRepository(), authSecret: 'auth-secret-auth-secret', ticketSecret: 'ticket-secret-ticket-secret' });
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      baseUrl = `http://127.0.0.1:${server.address().port}`;
    });
    after(async () => {});

    async function call(method, path, { token, body } = {}) {
      const headers = {};
      if (token) headers.authorization = `Bearer ${token}`;
      if (body !== undefined) headers['content-type'] = 'application/json';
      const response = await fetch(`${baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: response.status, body: await response.json() };
    }
    const signUp = async (n, role) =>
      (await call('POST', '/api/auth/signup', { body: { name: n, email: `${n}@example.com`, password: 'password-123', role } })).body.token;

    it('edit, forbid, and list over HTTP', async () => {
      const [org, other, attendee] = await Promise.all([signUp('olu', 'organizer'), signUp('eze', 'organizer'), signUp('ada', 'attendee')]);
      const event = (await call('POST', '/api/events', { token: org, body: { title: 'Gala', city: 'Lagos', startsAt: '2027-02-01T17:00:00Z' } })).body;
      const tier = (await call('POST', `/api/events/${event.id}/tiers`, { token: org, body: { name: 'General', priceCents: 1000, capacity: 2 } })).body;
      await call('POST', `/api/events/${event.id}/publish`, { token: org });
      const booked = await call('POST', '/api/bookings', { token: attendee, body: { tierId: tier.id, quantity: 2 } });
      await call('POST', `/api/bookings/${booked.body.reference}/pay`, { token: attendee, body: { paymentToken: 'tok_success' } });

      assert.equal((await call('PATCH', `/api/events/${event.id}`, { token: org, body: { title: 'Gala 2' } })).body.title, 'Gala 2');
      assert.equal((await call('PATCH', `/api/events/${event.id}`, { token: other, body: { title: 'x' } })).status, 403);
      assert.equal((await call('PATCH', `/api/events/${event.id}`, { token: attendee, body: { title: 'x' } })).status, 403);
      assert.equal((await call('PATCH', `/api/events/${event.id}`, { body: { title: 'x' } })).status, 401);
      const low = await call('PATCH', `/api/events/${event.id}/tiers/${tier.id}`, { token: org, body: { capacity: 1 } });
      assert.equal(low.status, 409);
      assert.equal(low.body.error.code, 'TIER_BELOW_SOLD');

      const list = await call('GET', `/api/events/${event.id}/bookings`, { token: org });
      assert.equal(list.status, 200);
      assert.equal(list.body.bookings[0].attendeeName, 'ada');
      assert.equal(list.body.summary.revenueCents, 2000);
      assert.equal((await call('GET', `/api/events/${event.id}/bookings`, { token: other })).status, 403);
      assert.equal((await call('GET', `/api/events/${event.id}/bookings`, { token: attendee })).status, 403);
      assert.equal((await call('GET', `/api/events/${event.id}/bookings?limit=0`, { token: org })).status, 400);
      await new Promise((resolve) => server.close(resolve));
    });
  });
}

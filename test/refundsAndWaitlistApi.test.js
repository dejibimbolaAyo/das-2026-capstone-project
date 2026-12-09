// The Build 8 routes, called over real HTTP with a clock the test controls.

import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { OFFER_MINUTES } from '../src/config.js';
import { signToken } from '../src/lib/token.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createTicketingServer } from '../src/server.js';
import { createManualClock, DAY_MS, EVENT_STARTS_AT, MINUTE_MS, REPOSITORIES } from './support/world.js';

const SECRET = 'test-secret-test-secret';
const roleOf = (user) => (user.startsWith('org') ? 'organizer' : user.startsWith('staff') ? 'staff' : 'attendee');
const tokenFor = (user) => signToken({ sub: user, role: roleOf(user) }, SECRET);

for (const [name, makeRepository] of Object.entries(REPOSITORIES)) {
  describe(`refund and waitlist routes (${name} repository)`, () => {
    let server;
    let baseUrl;
    let clock;

    beforeEach(async () => {
      if (server) await new Promise((resolve) => server.close(resolve));
      clock = createManualClock('2026-06-01T12:00:00.000Z');
      server = createTicketingServer({ repository: makeRepository(), authSecret: SECRET, clock });
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      baseUrl = `http://127.0.0.1:${server.address().port}`;
    });

    after(async () => {
      if (server) await new Promise((resolve) => server.close(resolve));
    });

    async function call(method, path, { user, body } = {}) {
      const headers = {};
      if (user) headers.authorization = `Bearer ${tokenFor(user)}`;
      if (body !== undefined) headers['content-type'] = 'application/json';
      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    }

    async function publishedTier(capacity) {
      const event = (await call('POST', '/api/events', {
        user: 'org-1',
        body: { title: 'Lagos Tech Meetup', city: 'Lagos', startsAt: EVENT_STARTS_AT },
      })).body;
      const tier = (await call('POST', `/api/events/${event.id}/tiers`, {
        user: 'org-1',
        body: { name: 'General', priceCents: 500000, capacity },
      })).body;
      await call('POST', `/api/events/${event.id}/publish`, { user: 'org-1' });
      return tier;
    }

    const book = (user, tierId, quantity = 1) => call('POST', '/api/bookings', { user, body: { tierId, quantity } });
    const pay = (user, reference) =>
      call('POST', `/api/bookings/${reference}/pay`, { user, body: { paymentToken: 'tok_success' } });
    const assertError = (result, status, code) => {
      assert.equal(result.status, status);
      assert.equal(result.body.error.code, code);
    };

    it('previews and then pays the refund for a paid booking', async () => {
      const tier = await publishedTier(5);
      const booking = (await book('ada', tier.id, 2)).body;
      await pay('ada', booking.reference);
      clock.set(Date.parse(EVENT_STARTS_AT) - 3 * DAY_MS);

      const preview = await call('GET', `/api/bookings/${booking.reference}/refund`, { user: 'ada' });
      assert.deepEqual(preview.body, { percent: 50, refundCents: 500000 });

      const cancelled = await call('POST', `/api/bookings/${booking.reference}/cancel`, { user: 'ada' });
      assert.equal(cancelled.status, 200);
      assert.equal(cancelled.body.status, 'refunded');
      assert.equal(cancelled.body.refundCents, 500000);
    });

    it('rejects a cancel after the event started with EVENT_STARTED, and a second cancel with INVALID_TRANSITION', async () => {
      const tier = await publishedTier(5);
      const first = (await book('ada', tier.id)).body;
      await pay('ada', first.reference);
      clock.set(Date.parse(EVENT_STARTS_AT) + MINUTE_MS);
      assertError(await call('POST', `/api/bookings/${first.reference}/cancel`, { user: 'ada' }), 409, 'EVENT_STARTED');

      clock.set(Date.parse(EVENT_STARTS_AT) - 10 * DAY_MS);
      await call('POST', `/api/bookings/${first.reference}/cancel`, { user: 'ada' });
      assertError(await call('POST', `/api/bookings/${first.reference}/cancel`, { user: 'ada' }), 409, 'INVALID_TRANSITION');
    });

    it('rejects paying after the hold time with BOOKING_EXPIRED, and shows the deadline', async () => {
      const tier = await publishedTier(5);
      const booking = (await book('ada', tier.id)).body;
      assert.equal(booking.holdExpiresAt, new Date(clock.now().getTime() + 10 * MINUTE_MS).toISOString());

      clock.advance(10 * MINUTE_MS);
      assertError(await pay('ada', booking.reference), 409, 'BOOKING_EXPIRED');
    });

    it('runs the waitlist end to end: join, get offered, accept, pay', async () => {
      const tier = await publishedTier(1);
      const holder = (await book('holder', tier.id)).body;
      const join = (user) => call('POST', '/api/waitlist', { user, body: { tierId: tier.id, quantity: 1 } });

      const joined = await join('ada');
      assert.equal(joined.status, 201);
      assert.equal(joined.body.status, 'waiting');
      assertError(await join('ada'), 409, 'ALREADY_ON_WAITLIST');

      await call('POST', `/api/bookings/${holder.reference}/cancel`, { user: 'holder' });
      const [entry] = (await call('GET', '/api/waitlist', { user: 'ada' })).body.entries;
      assert.equal(entry.status, 'offered');
      assert.equal(entry.tierName, 'General');

      const accepted = await call('POST', `/api/waitlist/${entry.id}/accept`, { user: 'ada' });
      assert.equal(accepted.status, 201);
      assert.equal(accepted.body.status, 'pending');
      assert.equal((await pay('ada', accepted.body.reference)).body.status, 'paid');
    });

    it('rejects joining a tier that has seats with NOT_SOLD_OUT, and accepting an expired offer with OFFER_EXPIRED', async () => {
      const tier = await publishedTier(1);
      assertError(
        await call('POST', '/api/waitlist', { user: 'ada', body: { tierId: tier.id, quantity: 1 } }),
        409,
        'NOT_SOLD_OUT',
      );

      const holder = (await book('holder', tier.id)).body;
      const joined = (await call('POST', '/api/waitlist', { user: 'ada', body: { tierId: tier.id, quantity: 1 } })).body;
      await call('POST', `/api/bookings/${holder.reference}/cancel`, { user: 'holder' });
      clock.advance(OFFER_MINUTES * MINUTE_MS);

      assertError(await call('POST', `/api/waitlist/${joined.id}/accept`, { user: 'ada' }), 409, 'OFFER_EXPIRED');
    });

    it('lets only attendees use the waitlist and the refund preview', async () => {
      const tier = await publishedTier(1);
      const body = { tierId: tier.id, quantity: 1 };
      assertError(await call('POST', '/api/waitlist', { body }), 401, 'UNAUTHENTICATED');
      assertError(await call('POST', '/api/waitlist', { user: 'org-1', body }), 403, 'FORBIDDEN');
      assertError(await call('GET', '/api/waitlist', { user: 'staff-1' }), 403, 'FORBIDDEN');
      assertError(await call('POST', '/api/waitlist/x/accept', { user: 'org-1' }), 403, 'FORBIDDEN');
      assertError(await call('GET', '/api/bookings/ABCD2345/refund', { user: 'org-1' }), 403, 'FORBIDDEN');
    });

    it("keeps one attendee's waitlist entry and refund preview private", async () => {
      const tier = await publishedTier(1);
      const holder = (await book('holder', tier.id)).body;
      const entry = (await call('POST', '/api/waitlist', { user: 'ada', body: { tierId: tier.id, quantity: 1 } })).body;

      assertError(await call('POST', `/api/waitlist/${entry.id}/accept`, { user: 'bayo' }), 403, 'FORBIDDEN');
      assertError(await call('GET', `/api/bookings/${holder.reference}/refund`, { user: 'bayo' }), 403, 'FORBIDDEN');
      assert.deepEqual((await call('GET', '/api/waitlist', { user: 'bayo' })).body.entries, []);
    });
  });
}

describe('the server runs the maintenance job on a timer', () => {
  it('expires an unpaid booking without anyone asking', async () => {
    const clock = createManualClock('2026-06-01T12:00:00.000Z');
    const server = createTicketingServer({
      repository: createMemoryRepository(),
      authSecret: SECRET,
      clock,
      maintenanceIntervalMs: 10,
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const call = async (method, path, user, body) => {
      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: { authorization: `Bearer ${tokenFor(user)}`, 'content-type': 'application/json' },
        body: body && JSON.stringify(body),
      });
      return response.json();
    };

    try {
      const event = await call('POST', '/api/events', 'org-1', { title: 'Gala', city: 'Lagos', startsAt: EVENT_STARTS_AT });
      const tier = await call('POST', `/api/events/${event.id}/tiers`, 'org-1', { name: 'General', priceCents: 100, capacity: 1 });
      await call('POST', `/api/events/${event.id}/publish`, 'org-1');
      const booking = await call('POST', '/api/bookings', 'ada', { tierId: tier.id, quantity: 1 });

      clock.advance(10 * MINUTE_MS);
      await new Promise((resolve) => setTimeout(resolve, 100));

      assert.equal((await call('GET', `/api/bookings/${booking.reference}`, 'ada')).status, 'cancelled');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

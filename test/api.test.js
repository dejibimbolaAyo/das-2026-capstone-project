// API-level tests: start the real server on a free port and talk to it with fetch.
// One test (or more) for every acceptance criterion of S02 to S07.
// Build 5: the whole suite runs twice, once per repository, so SQLite must
// behave exactly like the in-memory version.

import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createTicketingServer } from '../src/server.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { signToken } from '../src/lib/token.js';
import { createClock } from '../src/lib/clock.js';

const ORGANIZER = 'org-1';
const ADA = 'ada';
const BAYO = 'bayo';

let server;
let baseUrl;
let gateway;
let clock;

const SECRET = 'test-secret-test-secret';
// Every name in these tests becomes a user with a signed token. Names starting
// with "org" are organizers, the rest are attendees.
const tokenFor = (user) => signToken({ sub: user, role: user.startsWith('org') ? 'organizer' : 'attendee' }, SECRET);

const REPOSITORIES = { memory: createMemoryRepository, sqlite: createSqliteRepository };

for (const [name, makeRepository] of Object.entries(REPOSITORIES)) {
  describe(`REST API (${name} repository)`, () => {
    let server;
    let baseUrl;
    let gateway;

    // A fresh server for every test, so no test depends on another.
    beforeEach(async () => {
      if (server) await new Promise((resolve) => server.close(resolve));

      gateway = createMockPaymentGateway();
      clock = createClock();

      server = createTicketingServer({
        repository: makeRepository(),
        paymentGateway: gateway,
        authSecret: SECRET,
        clock,
      });

      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
      });

      baseUrl = `http://127.0.0.1:${server.address().port}`;
    });

    after(async () => {
      if (server) await new Promise((resolve) => server.close(resolve));
    });

    async function call(method, path, { user, token, body } = {}) {
      const headers = {};
      if (token) headers.authorization = `Bearer ${token}`;
      else if (user) headers.authorization = `Bearer ${tokenFor(user)}`;
      if (body !== undefined) headers['content-type'] = 'application/json';
      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    }

    const assertError = (result, status, code) => {
      assert.equal(result.status, status);
      // Every error has exactly the same shape.
      assert.deepEqual(Object.keys(result.body), ['error']);
      assert.deepEqual(Object.keys(result.body.error), ['code', 'message']);
      assert.equal(result.body.error.code, code);
    };

    async function createEvent(overrides = {}) {
      const result = await call('POST', '/api/events', {
        user: ORGANIZER,
        body: { title: 'Lagos Tech Meetup', city: 'Lagos', venue: 'Landmark Centre', startsAt: '2026-12-05T17:00:00Z', ...overrides },
      });
      assert.equal(result.status, 201);
      return result.body;
    }

    async function addTier(eventId, tier = {}) {
      const result = await call('POST', `/api/events/${eventId}/tiers`, {
        user: ORGANIZER,
        body: { name: 'General', priceCents: 500000, capacity: 100, ...tier },
      });
      assert.equal(result.status, 201);
      return result.body;
    }

    async function publishedEventWithTier(tier, event) {
      const created = await createEvent(event);
      const added = await addTier(created.id, tier);
      assert.equal((await call('POST', `/api/events/${created.id}/publish`, { user: ORGANIZER })).status, 200);
      return { event: created, tier: added };
    }

    async function book(user, tierId, quantity) {
      return call('POST', '/api/bookings', { user, body: { tierId, quantity } });
    }

    async function signup(name, email) {
      const result = await call('POST', '/api/auth/signup', {
        body: { name, email, password: 'test-password-123', role: 'attendee' },
      });
      assert.equal(result.status, 201);
      return result.body;
    }

    const pay = (user, reference, paymentToken = 'tok_success') =>
      call('POST', `/api/bookings/${reference}/pay`, { user, body: { paymentToken } });

    describe('S02 create an event', () => {
      it('saves a draft with a new id that is not on the public list', async () => {
        const event = await createEvent();
        assert.equal(event.status, 'draft');
        assert.match(event.id, /^[0-9a-f-]{36}$/);
        assert.equal(event.organizerId, ORGANIZER);
        const list = await call('GET', '/api/events');
        assert.deepEqual(list.body.events, []);
      });

      for (const [label, body] of [
        ['a missing title', { title: '' }],
        ['a missing city', { city: undefined }],
        ['a date that is not a real date', { startsAt: 'not-a-date' }],
      ]) {
        it(`rejects ${label} with VALIDATION and saves nothing`, async () => {
          const result = await call('POST', '/api/events', {
            user: ORGANIZER,
            body: { title: 'T', city: 'Lagos', startsAt: '2026-12-05', ...body },
          });
          assertError(result, 400, 'VALIDATION');
          // Prove nothing was saved: a valid event can be created and is the only one.
          const event = await createEvent();
          await addTier(event.id);
          await call('POST', `/api/events/${event.id}/publish`, { user: ORGANIZER });
          assert.equal((await call('GET', '/api/events')).body.events.length, 1);
        });
      }

      it('requires a login token', async () => {
        const result = await call('POST', '/api/events', { body: { title: 'T', city: 'Lagos', startsAt: '2026-12-05' } });
        assertError(result, 401, 'UNAUTHENTICATED');
      });

      it('rejects a body that is not a JSON object', async () => {
        assertError(await call('POST', '/api/events', { user: ORGANIZER, body: [1, 2] }), 400, 'VALIDATION');
        assertError(await call('POST', '/api/events', { user: ORGANIZER }), 400, 'VALIDATION');
      });
    });

    describe('S03 add ticket tiers', () => {
      it('saves a tier with 0 sold and every seat left', async () => {
        const event = await createEvent();
        const tier = await addTier(event.id, { name: 'General', priceCents: 500000, capacity: 100 });
        assert.equal(tier.sold, 0);
        assert.equal(tier.seatsLeft, 100);
        assert.equal(tier.priceCents, 500000);
      });

      it('rejects a price that is not a whole number, or a capacity below 1', async () => {
        const event = await createEvent();
        for (const body of [
          { name: 'VIP', priceCents: 199.99, capacity: 5 },
          { name: 'VIP', priceCents: '500', capacity: 5 },
          { name: 'VIP', priceCents: 500, capacity: 0 },
        ]) {
          assertError(await call('POST', `/api/events/${event.id}/tiers`, { user: ORGANIZER, body }), 400, 'VALIDATION');
        }
      });

      it('rejects an event id that does not exist with NOT_FOUND', async () => {
        const result = await call('POST', '/api/events/no-such-event/tiers', {
          user: ORGANIZER,
          body: { name: 'General', priceCents: 100, capacity: 1 },
        });
        assertError(result, 404, 'NOT_FOUND');
      });

      it('only lets the organizer of the event add tiers', async () => {
        const event = await createEvent();
        const result = await call('POST', `/api/events/${event.id}/tiers`, {
          user: ADA,
          body: { name: 'General', priceCents: 100, capacity: 1 },
        });
        assertError(result, 403, 'FORBIDDEN');
      });
    });

    describe('S04 publish and unpublish', () => {
      it('publishing puts the event on the public list, unpublishing takes it off', async () => {
        const { event } = await publishedEventWithTier();
        assert.deepEqual((await call('GET', '/api/events')).body.events.map((e) => e.id), [event.id]);

        const result = await call('POST', `/api/events/${event.id}/unpublish`, { user: ORGANIZER });
        assert.equal(result.body.status, 'draft');
        assert.deepEqual((await call('GET', '/api/events')).body.events, []);
      });

      it('cannot publish an event with no tiers', async () => {
        const event = await createEvent();
        assertError(await call('POST', `/api/events/${event.id}/publish`, { user: ORGANIZER }), 409, 'INVALID_STATE');
      });

      it('only the organizer can publish', async () => {
        const event = await createEvent();
        await addTier(event.id);
        assertError(await call('POST', `/api/events/${event.id}/publish`, { user: ADA }), 403, 'FORBIDDEN');
      });

      it('hides a draft from everyone except its organizer', async () => {
        const event = await createEvent();
        assertError(await call('GET', `/api/events/${event.id}`, { user: ADA }), 404, 'NOT_FOUND');
        assert.equal((await call('GET', `/api/events/${event.id}`, { user: ORGANIZER })).status, 200);
      });
    });

    describe('S05 search, filter and sort', () => {
      beforeEach(async () => {
        await publishedEventWithTier({ priceCents: 300000 }, { title: 'Lagos Tech Meetup', city: 'Lagos', startsAt: '2026-12-05T17:00:00Z' });
        await publishedEventWithTier({ priceCents: 100000 }, { title: 'Abuja Jazz Night', city: 'Abuja', startsAt: '2026-12-05T19:00:00Z' });
        await publishedEventWithTier({ priceCents: 900000 }, { title: 'Lagos Art Fair', city: 'Lagos', startsAt: '2026-12-05T17:00:00Z' });
      });

      const titles = (result) => result.body.events.map((event) => event.title);

      it('searches by text, ignoring case', async () => {
        assert.deepEqual(titles(await call('GET', '/api/events?q=JAZZ')), ['Abuja Jazz Night']);
      });

      it('filters by city, ignoring case', async () => {
        assert.deepEqual(titles(await call('GET', '/api/events?city=lagos&sort=date')), ['Lagos Art Fair', 'Lagos Tech Meetup']);
      });

      it('filters by maximum price and sorts cheapest first', async () => {
        assert.deepEqual(titles(await call('GET', '/api/events?maxPriceCents=500000&sort=price')), [
          'Abuja Jazz Night',
          'Lagos Tech Meetup',
        ]);
      });

      it('sorts by date, with same-day events in title order', async () => {
        assert.deepEqual(titles(await call('GET', '/api/events?sort=date')), [
          'Abuja Jazz Night',
          'Lagos Art Fair',
          'Lagos Tech Meetup',
        ]);
      });

      it('includes the whole day when filtering up to a date', async () => {
        assert.equal(titles(await call('GET', '/api/events?to=2026-12-05')).length, 3);
        assert.equal(titles(await call('GET', '/api/events?to=2026-12-04')).length, 0);
      });

      it('returns total, limit and offset beside the events', async () => {
        const { body } = await call('GET', '/api/events?sort=date');
        assert.equal(body.total, 3);
        assert.equal(body.limit, 20);
        assert.equal(body.offset, 0);
      });

      it('pages through the results without repeating or skipping any', async () => {
        const first = await call('GET', '/api/events?sort=date&limit=2');

        assert.deepEqual(titles(first), [
          'Abuja Jazz Night',
          'Lagos Art Fair',
        ]);
        assert.equal(first.body.total, 3);

        const second = await call('GET', '/api/events?sort=date&limit=2&offset=2');

        assert.deepEqual(titles(second), ['Lagos Tech Meetup']);
        assert.equal(second.body.total, 3);

        assert.deepEqual(
          titles(await call('GET', '/api/events?sort=date&limit=2&offset=10')),
          [],
        );
      });

      it('caps the page size at 100', async () => {
        assert.equal((await call('GET', '/api/events?limit=5000')).body.limit, 100);
      });

      for (const query of ['limit=0', 'limit=-1', 'limit=abc', 'limit=2.5', 'offset=-1', 'offset=x']) {
        it(`rejects ${query} with VALIDATION`, async () => {
          assertError(await call('GET', `/api/events?${query}`), 400, 'VALIDATION');
        });
      }

      for (const query of ['from=yesterday', 'maxPriceCents=12.5', 'maxPriceCents=abc', 'sort=random']) {
        it(`rejects ${query} with VALIDATION`, async () => {
          assertError(await call('GET', `/api/events?${query}`), 400, 'VALIDATION');
        });
      }
    });

    describe('S06 book tickets', () => {
      it('creates a pending booking priced in whole cents and reduces the seats left', async () => {
        const { event, tier } = await publishedEventWithTier({ priceCents: 2500, capacity: 3 });
        const result = await book(ADA, tier.id, 2);
        assert.equal(result.status, 201);
        assert.equal(result.body.status, 'pending');
        assert.equal(result.body.quantity, 2);
        assert.equal(result.body.amountCents, 5000);
        assert.match(result.body.reference, /^[A-Z2-9]{8}$/);
        assert.equal('userId' in result.body, false);

        const view = await call('GET', `/api/events/${event.id}`);
        assert.equal(view.body.tiers[0].seatsLeft, 1);
      });

      it('rejects booking more seats than are left with SOLD_OUT and changes nothing', async () => {
        const { event, tier } = await publishedEventWithTier({ capacity: 3 });
        await book(ADA, tier.id, 2);
        assertError(await book(BAYO, tier.id, 2), 409, 'SOLD_OUT');
        assert.equal((await call('GET', `/api/events/${event.id}`)).body.tiers[0].seatsLeft, 1);
      });

      for (const quantity of [0, -1, 1.5, 11, '2']) {
        it(`rejects quantity ${JSON.stringify(quantity)} with VALIDATION`, async () => {
          const { tier } = await publishedEventWithTier();
          assertError(await book(ADA, tier.id, quantity), 400, 'VALIDATION');
        });
      }

      it('rejects an unknown tier with NOT_FOUND and a draft event with INVALID_STATE', async () => {
        assertError(await book(ADA, 'no-such-tier', 1), 404, 'NOT_FOUND');
        const draft = await createEvent();
        const tier = await addTier(draft.id);
        assertError(await book(ADA, tier.id, 1), 409, 'INVALID_STATE');
      });
    });

    describe('S07 pay for a booking (mock payment)', () => {
      async function pendingBooking() {
        const { tier } = await publishedEventWithTier({ priceCents: 2500, capacity: 5 });
        return (await book(ADA, tier.id, 2)).body;
      }

      it('a valid mock card makes the booking paid and shows the reference', async () => {
        const booking = await pendingBooking();
        const result = await pay(ADA, booking.reference);
        assert.equal(result.status, 200);
        assert.equal(result.body.status, 'paid');
        assert.equal(result.body.reference, booking.reference);
        assert.equal(gateway.chargeCount, 1);
      });

      it('a declined card returns PAYMENT_DECLINED, the booking stays pending, and a retry works', async () => {
        const booking = await pendingBooking();
        assertError(await pay(ADA, booking.reference, 'tok_declined'), 402, 'PAYMENT_DECLINED');
        assert.equal((await call('GET', `/api/bookings/${booking.reference}`, { user: ADA })).body.status, 'pending');
        assert.equal(gateway.chargeCount, 0);
        assert.equal((await pay(ADA, booking.reference)).body.status, 'paid');
      });

      it('paying a cancelled booking is rejected with INVALID_TRANSITION', async () => {
        const booking = await pendingBooking();
        assert.equal((await call('POST', `/api/bookings/${booking.reference}/cancel`, { user: ADA })).status, 200);
        assertError(await pay(ADA, booking.reference), 409, 'INVALID_TRANSITION');
        assert.equal(gateway.chargeCount, 0);
      });

      it('paying twice is rejected and the card is charged only once', async () => {
        const booking = await pendingBooking();
        await pay(ADA, booking.reference);
        assertError(await pay(ADA, booking.reference), 409, 'INVALID_TRANSITION');
        assert.equal(gateway.chargeCount, 1);
      });

      it('two pay requests at the same moment still charge only once', async () => {
        const slowGateway = createMockPaymentGateway({ delayMs: 20 });
        await new Promise((resolve) => server.close(resolve));
        server = createTicketingServer({
          repository: makeRepository(),
          paymentGateway: slowGateway,
          authSecret: SECRET,
          clock,
        });
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
        baseUrl = `http://127.0.0.1:${server.address().port}`;

        const booking = await pendingBooking();
        const results = await Promise.all([pay(ADA, booking.reference), pay(ADA, booking.reference)]);
        assert.ok(results.every((result) => result.status === 200 || result.status === 409));
        assert.equal(slowGateway.chargeCount, 1);
      });

      it('only the person who made the booking can pay for it', async () => {
        const booking = await pendingBooking();
        assertError(await pay(BAYO, booking.reference), 403, 'FORBIDDEN');
        assertError(await pay(undefined, booking.reference), 401, 'UNAUTHENTICATED');
      });

      it('requires a payment token and an existing booking', async () => {
        const booking = await pendingBooking();
        assertError(await call('POST', `/api/bookings/${booking.reference}/pay`, { user: ADA, body: {} }), 400, 'VALIDATION');
        assertError(await pay(ADA, 'NOPE2345'), 404, 'NOT_FOUND');
      });
    });

    describe('Build 8 waitlist API', () => {
      it('rejects joining before sell-out, prevents duplicates, and keeps lists private', async () => {
        const { tier } = await publishedEventWithTier({ capacity: 2 });
        const first = await signup('Waitlist One', 'waitlist-one@example.com');
        const second = await signup('Waitlist Two', 'waitlist-two@example.com');

        assertError(await call('POST', '/api/waitlist', {
          token: first.token,
          body: { tierId: tier.id, quantity: 1 },
        }), 409, 'NOT_SOLD_OUT');

        await book(ADA, tier.id, 2);

        const joined = await call('POST', '/api/waitlist', {
          token: first.token,
          body: { tierId: tier.id, quantity: 1 },
        });
        assert.equal(joined.status, 201);
        assert.equal(joined.body.status, 'waiting');

        assertError(await call('POST', '/api/waitlist', {
          token: first.token,
          body: { tierId: tier.id, quantity: 1 },
        }), 409, 'ALREADY_ON_WAITLIST');

        const secondJoined = await call('POST', '/api/waitlist', {
          token: second.token,
          body: { tierId: tier.id, quantity: 1 },
        });
        assert.equal(secondJoined.status, 201);

        const firstList = await call('GET', '/api/waitlist', { token: first.token });
        const secondList = await call('GET', '/api/waitlist', { token: second.token });

        assert.equal(firstList.status, 200);
        assert.equal(firstList.body.entries.length, 1);
        assert.equal(firstList.body.entries[0].userId, first.user.id);
        assert.equal(secondList.body.entries.length, 1);
        assert.equal(secondList.body.entries[0].userId, second.user.id);
      });

      it('offers seats in FIFO order and accepts an offer as a pending booking', async () => {
        const { event, tier } = await publishedEventWithTier({
          priceCents: 2500,
          capacity: 1,
        });

        const first = await signup('First in Queue', 'first-queue@example.com');
        const second = await signup('Second in Queue', 'second-queue@example.com');
        const originalBooking = (await book(ADA, tier.id, 1)).body;

        await call('POST', '/api/waitlist', {
          token: first.token,
          body: { tierId: tier.id, quantity: 1 },
        });
        await call('POST', '/api/waitlist', {
          token: second.token,
          body: { tierId: tier.id, quantity: 1 },
        });

        const cancelled = await call(
          'POST',
          `/api/bookings/${originalBooking.reference}/cancel`,
          { user: ADA },
        );
        assert.equal(cancelled.status, 200);

        const firstList = await call('GET', '/api/waitlist', { token: first.token });
        const secondList = await call('GET', '/api/waitlist', { token: second.token });

        assert.equal(firstList.body.offers.length, 1);
        assert.equal(firstList.body.offers[0].status, 'active');
        assert.equal(secondList.body.offers.length, 0);

        const offer = firstList.body.offers[0];
        const accepted = await call(
          'POST',
          `/api/waitlist/offers/${offer.id}/accept`,
          { token: first.token },
        );

        assert.equal(accepted.status, 201);
        assert.equal(accepted.body.status, 'pending');
        assert.equal(accepted.body.quantity, 1);
        assert.equal(accepted.body.amountCents, 2500);

        const eventAfterAcceptance = await call('GET', `/api/events/${event.id}`);
        assert.equal(eventAfterAcceptance.body.tiers[0].seatsLeft, 0);

        const released = await call(
          'POST',
          `/api/bookings/${accepted.body.reference}/cancel`,
          { token: first.token },
        );
        assert.equal(released.status, 200);

        const nextList = await call('GET', '/api/waitlist', { token: second.token });
        assert.equal(nextList.body.offers.length, 1);
        assert.equal(nextList.body.offers[0].status, 'active');
      });
    });
    describe('S10 unpaid booking expiry', () => {
      const HOLD_DURATION_MS = 10 * 60 * 1000;

      async function pendingBooking() {
        const { event, tier } = await publishedEventWithTier({
          priceCents: 2500,
          capacity: 3,
        });

        const booking = (await book(ADA, tier.id, 2)).body;
        return { event, tier, booking };
      }

      it('expires an unpaid booking after 10 minutes and releases its seats', async () => {
        const { event, booking } = await pendingBooking();

        clock.advance(HOLD_DURATION_MS);

        const result = await call('GET', `/api/bookings/${booking.reference}`, {
          user: ADA,
        });

        assert.equal(result.status, 200);
        assert.equal(result.body.status, 'expired');
        assert.equal(
          (await call('GET', `/api/events/${event.id}`)).body.tiers[0].seatsLeft,
          3,
        );
      });

      it('expires bookings when the attendee opens My Tickets', async () => {
        const { event, booking } = await pendingBooking();

        clock.advance(HOLD_DURATION_MS);

        const result = await call('GET', '/api/bookings', { user: ADA });

        assert.equal(result.status, 200);
        assert.equal(result.body.bookings[0].reference, booking.reference);
        assert.equal(result.body.bookings[0].status, 'expired');
        assert.equal(
          (await call('GET', `/api/events/${event.id}`)).body.tiers[0].seatsLeft,
          3,
        );
      });

      it('does not release the same seats twice when an expired booking is accessed again', async () => {
        const { event, booking } = await pendingBooking();

        clock.advance(HOLD_DURATION_MS);

        await call('GET', `/api/bookings/${booking.reference}`, { user: ADA });
        await call('GET', `/api/bookings/${booking.reference}`, { user: ADA });

        assert.equal(
          (await call('GET', `/api/events/${event.id}`)).body.tiers[0].seatsLeft,
          3,
        );
      });

      it('rejects payment after expiry without charging the card', async () => {
        const { event, booking } = await pendingBooking();

        clock.advance(HOLD_DURATION_MS);

        assertError(
          await pay(ADA, booking.reference),
          409,
          'BOOKING_EXPIRED',
        );

        assert.equal(gateway.chargeCount, 0);
        assert.equal(
          (await call('GET', `/api/events/${event.id}`)).body.tiers[0].seatsLeft,
          3,
        );
      });

      it('does not expire a booking that was already paid', async () => {
        const { event, booking } = await pendingBooking();

        await pay(ADA, booking.reference);
        clock.advance(HOLD_DURATION_MS);

        const result = await call('GET', `/api/bookings/${booking.reference}`, {
          user: ADA,
        });

        assert.equal(result.status, 200);
        assert.equal(result.body.status, 'paid');
        assert.equal(
          (await call('GET', `/api/events/${event.id}`)).body.tiers[0].seatsLeft,
          1,
        );
      });
    });

    describe('cancelling bookings and refunds', () => {
      const DAY_MS = 24 * 60 * 60 * 1000;

      function eventStartingIn(days) {
        return new Date(Date.now() + days * DAY_MS).toISOString();
      }

      async function paidBooking(daysUntilEvent, { priceCents = 10001, capacity = 3 } = {}) {
        const { event, tier } = await publishedEventWithTier(
          { priceCents, capacity },
          { startsAt: eventStartingIn(daysUntilEvent) },
        );

        const booking = (await book(ADA, tier.id, 1)).body;
        await pay(ADA, booking.reference);

        return { event, tier, booking };
      }

      it('cancels a pending booking and frees its seats', async () => {
        const { event, tier } = await publishedEventWithTier({ capacity: 3 });
        const booking = (await book(ADA, tier.id, 3)).body;

        const result = await call('POST', `/api/bookings/${booking.reference}/cancel`, {
          user: ADA,
        });

        assert.equal(result.status, 200);
        assert.equal(result.body.status, 'cancelled');
        assert.equal((await call('GET', `/api/events/${event.id}`)).body.tiers[0].seatsLeft, 3);
      });

      it('issues a full refund when cancelling at least 7 days before the event', async () => {
        const { event, booking } = await paidBooking(10);

        const result = await call('POST', `/api/bookings/${booking.reference}/cancel`, {
          user: ADA,
        });

        assert.equal(result.status, 200);
        assert.equal(result.body.status, 'refunded');
        assert.equal(result.body.refundAmountCents, 10001);
        assert.equal(gateway.refundCount, 1);
        assert.equal((await call('GET', `/api/events/${event.id}`)).body.tiers[0].seatsLeft, 3);
      });

      it('issues a 50% refund when cancelling between 2 and 7 days before the event', async () => {
        const { event, booking } = await paidBooking(3);

        const result = await call('POST', `/api/bookings/${booking.reference}/cancel`, {
          user: ADA,
        });

        assert.equal(result.status, 200);
        assert.equal(result.body.status, 'refunded');
        assert.equal(result.body.refundAmountCents, 5000);
        assert.equal(gateway.refundCount, 1);
        assert.equal((await call('GET', `/api/events/${event.id}`)).body.tiers[0].seatsLeft, 3);
      });

      it('cancels without a refund when the event is less than 2 days away', async () => {
        const { event, booking } = await paidBooking(1);

        const result = await call('POST', `/api/bookings/${booking.reference}/cancel`, {
          user: ADA,
        });

        assert.equal(result.status, 200);
        assert.equal(result.body.status, 'cancelled');
        assert.equal(result.body.refundAmountCents, 0);
        assert.equal(gateway.refundCount, 0);
        assert.equal((await call('GET', `/api/events/${event.id}`)).body.tiers[0].seatsLeft, 3);
      });

      it('rejects cancellation after the event has started', async () => {
        const { booking } = await paidBooking(-1);

        assertError(
          await call('POST', `/api/bookings/${booking.reference}/cancel`, { user: ADA }),
          409,
          'EVENT_STARTED',
        );

        assert.equal(gateway.refundCount, 0);
      });

      it('does not refund or release seats twice when cancellation is repeated', async () => {
        const { event, booking } = await paidBooking(10);

        const first = await call('POST', `/api/bookings/${booking.reference}/cancel`, {
          user: ADA,
        });

        assert.equal(first.status, 200);

        assertError(
          await call('POST', `/api/bookings/${booking.reference}/cancel`, { user: ADA }),
          409,
          'INVALID_TRANSITION',
        );

        assert.equal(gateway.refundCount, 1);
        assert.equal((await call('GET', `/api/events/${event.id}`)).body.tiers[0].seatsLeft, 3);
      });

      it('rejects cancelling someone elseâ€™s booking', async () => {
        const { tier } = await publishedEventWithTier();
        const booking = (await book(ADA, tier.id, 1)).body;

        assertError(
          await call('POST', `/api/bookings/${booking.reference}/cancel`, { user: BAYO }),
          403,
          'FORBIDDEN',
        );
      });

      it('rejects cancelling the same pending booking twice', async () => {
        const { tier } = await publishedEventWithTier();
        const booking = (await book(ADA, tier.id, 1)).body;

        await call('POST', `/api/bookings/${booking.reference}/cancel`, { user: ADA });

        assertError(
          await call('POST', `/api/bookings/${booking.reference}/cancel`, { user: ADA }),
          409,
          'INVALID_TRANSITION',
        );
      });
    });

  });
}

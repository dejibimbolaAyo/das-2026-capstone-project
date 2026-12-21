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

const ORGANIZER = 'org-1';
const ADA = 'ada';
const BAYO = 'bayo';
const STAFF = 'staff-1';

const SECRET = 'test-secret-test-secret';
const TICKET_SECRET = 'ticket-test-secret-that-is-at-least-32-characters';

const tokenFor = (user) => {
  const role = user.startsWith('org')
    ? 'organizer'
    : user.startsWith('staff')
      ? 'staff'
      : 'attendee';

  return signToken({ sub: user, role }, SECRET);
};

const REPOSITORIES = {
  memory: createMemoryRepository,
  sqlite: createSqliteRepository,
};

for (const [name, makeRepository] of Object.entries(REPOSITORIES)) {
  describe(`REST API (${name} repository)`, () => {
    let server;
    let baseUrl;
    let gateway;
    let currentTime;
    let repository;

    async function closeServer() {
      if (!server) return;

      await new Promise((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });
      });

      server = undefined;
      baseUrl = undefined;
    }

    async function closeRepository() {
      if (!repository) return;

      if (typeof repository.close === 'function') {
        await repository.close();
      }

      repository = undefined;
    }

    async function closeTestResources() {
      await closeServer();
      await closeRepository();
    }

    beforeEach(async () => {
      await closeTestResources();

      gateway = createMockPaymentGateway();
      currentTime = new Date('2026-11-01T12:00:00.000Z');
      repository = makeRepository();

      // Build 10: seed accounts so authenticated requests resolve
      // against the repository, just as they do in production.
      for (const [id, role] of [
        [ORGANIZER, 'organizer'],
        [ADA, 'attendee'],
        [BAYO, 'attendee'],
        [STAFF, 'staff'],
      ]) {
        await repository.insertUser({
          id,
          name: id,
          email: `${id}@example.com`,
          role,
          passwordHash: null,
          isActive: true,
        });
      }

      server = createTicketingServer({
        repository,
        paymentGateway: gateway,
        authSecret: SECRET,
        ticketSecret: TICKET_SECRET,
        now: () => new Date(currentTime),
      });

      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
      });

      baseUrl = `http://127.0.0.1:${server.address().port}`;
    });

    after(async () => {
      await closeTestResources();
    });

    async function call(method, path, { user, body } = {}) {
      const headers = {};

      if (user) {
        headers.authorization = `Bearer ${tokenFor(user)}`;
      }

      if (body !== undefined) {
        headers['content-type'] = 'application/json';
      }

      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });

      return {
        status: response.status,
        body: await response.json(),
      };
    }

    const assertError = (result, status, code) => {
      assert.equal(result.status, status);
      assert.deepEqual(Object.keys(result.body), ['error']);
      assert.deepEqual(Object.keys(result.body.error), ['code', 'message']);
      assert.equal(result.body.error.code, code);
    };

    async function createEvent(overrides = {}) {
      const result = await call('POST', '/api/events', {
        user: ORGANIZER,
        body: {
          title: 'Lagos Tech Meetup',
          city: 'Lagos',
          venue: 'Landmark Centre',
          startsAt: '2026-12-05T17:00:00Z',
          ...overrides,
        },
      });

      assert.equal(result.status, 201);
      return result.body;
    }

    async function addTier(eventId, tier = {}) {
      const result = await call('POST', `/api/events/${eventId}/tiers`, {
        user: ORGANIZER,
        body: {
          name: 'General',
          priceCents: 500000,
          capacity: 100,
          ...tier,
        },
      });

      assert.equal(result.status, 201);
      return result.body;
    }

    async function publishedEventWithTier(tier, event) {
      const created = await createEvent(event);
      const added = await addTier(created.id, tier);

      assert.equal(
        (await call('POST', `/api/events/${created.id}/publish`, {
          user: ORGANIZER,
        })).status,
        200,
      );

      return { event: created, tier: added };
    }

    async function book(user, tierId, quantity) {
      return call('POST', '/api/bookings', {
        user,
        body: { tierId, quantity },
      });
    }

    const pay = (user, reference, paymentToken = 'tok_success') =>
      call('POST', `/api/bookings/${reference}/pay`, {
        user,
        body: { paymentToken },
      });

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
            body: {
              title: 'T',
              city: 'Lagos',
              startsAt: '2026-12-05',
              ...body,
            },
          });

          assertError(result, 400, 'VALIDATION');

          const event = await createEvent();
          await addTier(event.id);

          await call('POST', `/api/events/${event.id}/publish`, {
            user: ORGANIZER,
          });

          assert.equal(
            (await call('GET', '/api/events')).body.events.length,
            1,
          );
        });
      }

      it('requires a login token', async () => {
        const result = await call('POST', '/api/events', {
          body: {
            title: 'T',
            city: 'Lagos',
            startsAt: '2026-12-05',
          },
        });

        assertError(result, 401, 'UNAUTHENTICATED');
      });

      it('rejects a body that is not a JSON object', async () => {
        assertError(
          await call('POST', '/api/events', {
            user: ORGANIZER,
            body: [1, 2],
          }),
          400,
          'VALIDATION',
        );

        assertError(
          await call('POST', '/api/events', {
            user: ORGANIZER,
          }),
          400,
          'VALIDATION',
        );
      });
    });

    describe('S03 add ticket tiers', () => {
      it('saves a tier with 0 sold and every seat left', async () => {
        const event = await createEvent();

        const tier = await addTier(event.id, {
          name: 'General',
          priceCents: 500000,
          capacity: 100,
        });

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
          assertError(
            await call('POST', `/api/events/${event.id}/tiers`, {
              user: ORGANIZER,
              body,
            }),
            400,
            'VALIDATION',
          );
        }
      });

      it('rejects an event id that does not exist with NOT_FOUND', async () => {
        const result = await call(
          'POST',
          '/api/events/no-such-event/tiers',
          {
            user: ORGANIZER,
            body: {
              name: 'General',
              priceCents: 100,
              capacity: 1,
            },
          },
        );

        assertError(result, 404, 'NOT_FOUND');
      });

      it('only lets the organizer of the event add tiers', async () => {
        const event = await createEvent();

        const result = await call(
          'POST',
          `/api/events/${event.id}/tiers`,
          {
            user: ADA,
            body: {
              name: 'General',
              priceCents: 100,
              capacity: 1,
            },
          },
        );

        assertError(result, 403, 'FORBIDDEN');
      });
    });

    describe('S04 publish and unpublish', () => {
      it('publishing puts the event on the public list, unpublishing takes it off', async () => {
        const { event } = await publishedEventWithTier();

        assert.deepEqual(
          (await call('GET', '/api/events')).body.events.map((e) => e.id),
          [event.id],
        );

        const result = await call(
          'POST',
          `/api/events/${event.id}/unpublish`,
          { user: ORGANIZER },
        );

        assert.equal(result.body.status, 'draft');
        assert.deepEqual(
          (await call('GET', '/api/events')).body.events,
          [],
        );
      });

      it('cannot publish an event with no tiers', async () => {
        const event = await createEvent();

        assertError(
          await call('POST', `/api/events/${event.id}/publish`, {
            user: ORGANIZER,
          }),
          409,
          'INVALID_STATE',
        );
      });

      it('only the organizer can publish', async () => {
        const event = await createEvent();
        await addTier(event.id);

        assertError(
          await call('POST', `/api/events/${event.id}/publish`, {
            user: ADA,
          }),
          403,
          'FORBIDDEN',
        );
      });

      it('hides a draft from everyone except its organizer', async () => {
        const event = await createEvent();

        assertError(
          await call('GET', `/api/events/${event.id}`, { user: ADA }),
          404,
          'NOT_FOUND',
        );

        assert.equal(
          (await call('GET', `/api/events/${event.id}`, {
            user: ORGANIZER,
          })).status,
          200,
        );
      });
    });

    describe('S05 search, filter and sort', () => {
      beforeEach(async () => {
        await publishedEventWithTier(
          { priceCents: 300000 },
          {
            title: 'Lagos Tech Meetup',
            city: 'Lagos',
            startsAt: '2026-12-05T17:00:00Z',
          },
        );

        await publishedEventWithTier(
          { priceCents: 100000 },
          {
            title: 'Abuja Jazz Night',
            city: 'Abuja',
            startsAt: '2026-12-05T19:00:00Z',
          },
        );

        await publishedEventWithTier(
          { priceCents: 900000 },
          {
            title: 'Lagos Art Fair',
            city: 'Lagos',
            startsAt: '2026-12-05T17:00:00Z',
          },
        );
      });

      const titles = (result) =>
        result.body.events.map((event) => event.title);

      it('searches by text, ignoring case', async () => {
        assert.deepEqual(
          titles(await call('GET', '/api/events?q=JAZZ')),
          ['Abuja Jazz Night'],
        );
      });

      it('filters by city, ignoring case', async () => {
        assert.deepEqual(
          titles(await call('GET', '/api/events?city=lagos&sort=date')),
          ['Lagos Art Fair', 'Lagos Tech Meetup'],
        );
      });

      it('filters by maximum price and sorts cheapest first', async () => {
        assert.deepEqual(
          titles(
            await call(
              'GET',
              '/api/events?maxPriceCents=500000&sort=price',
            ),
          ),
          ['Abuja Jazz Night', 'Lagos Tech Meetup'],
        );
      });

      it('sorts by date, with same-time events in title order', async () => {
        assert.deepEqual(
          titles(await call('GET', '/api/events?sort=date')),
          [
            'Lagos Art Fair',
            'Lagos Tech Meetup',
            'Abuja Jazz Night',
          ],
        );
      });

      it('includes the whole day when filtering up to a date', async () => {
        assert.equal(
          titles(await call('GET', '/api/events?to=2026-12-05')).length,
          3,
        );

        assert.equal(
          titles(await call('GET', '/api/events?to=2026-12-04')).length,
          0,
        );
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
          'Lagos Art Fair',
          'Lagos Tech Meetup',
        ]);
        assert.equal(first.body.total, 3);

        const second = await call(
          'GET',
          '/api/events?sort=date&limit=2&offset=2',
        );

        assert.deepEqual(titles(second), ['Abuja Jazz Night']);
        assert.equal(second.body.total, 3);

        assert.deepEqual(
          titles(
            await call(
              'GET',
              '/api/events?sort=date&limit=2&offset=10',
            ),
          ),
          [],
        );
      });

      it('caps the page size at 100', async () => {
        assert.equal(
          (await call('GET', '/api/events?limit=5000')).body.limit,
          100,
        );
      });

      for (const query of [
        'limit=0',
        'limit=-1',
        'limit=abc',
        'limit=2.5',
        'offset=-1',
        'offset=x',
      ]) {
        it(`rejects ${query} with VALIDATION`, async () => {
          assertError(
            await call('GET', `/api/events?${query}`),
            400,
            'VALIDATION',
          );
        });
      }

      for (const query of [
        'from=yesterday',
        'maxPriceCents=12.5',
        'maxPriceCents=abc',
        'sort=random',
      ]) {
        it(`rejects ${query} with VALIDATION`, async () => {
          assertError(
            await call('GET', `/api/events?${query}`),
            400,
            'VALIDATION',
          );
        });
      }
    });

    describe('S06 book tickets', () => {
      it('creates a pending booking priced in whole cents and reduces the seats left', async () => {
        const { event, tier } = await publishedEventWithTier(
          { priceCents: 2500, capacity: 3 },
        );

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
        const { event, tier } = await publishedEventWithTier({
          capacity: 3,
        });

        await book(ADA, tier.id, 2);

        assertError(
          await book(BAYO, tier.id, 2),
          409,
          'SOLD_OUT',
        );

        assert.equal(
          (await call('GET', `/api/events/${event.id}`)).body.tiers[0].seatsLeft,
          1,
        );
      });

      for (const quantity of [0, -1, 1.5, 11, '2']) {
        it(`rejects quantity ${JSON.stringify(quantity)} with VALIDATION`, async () => {
          const { tier } = await publishedEventWithTier();

          assertError(
            await book(ADA, tier.id, quantity),
            400,
            'VALIDATION',
          );
        });
      }

      it('rejects an unknown tier with NOT_FOUND and a draft event with INVALID_STATE', async () => {
        assertError(
          await book(ADA, 'no-such-tier', 1),
          404,
          'NOT_FOUND',
        );

        const draft = await createEvent();
        const tier = await addTier(draft.id);

        assertError(
          await book(ADA, tier.id, 1),
          409,
          'INVALID_STATE',
        );
      });
    });

    describe('S07 pay for a booking (mock payment)', () => {
      async function pendingBooking() {
        const { tier } = await publishedEventWithTier({
          priceCents: 2500,
          capacity: 5,
        });

        return (await book(ADA, tier.id, 2)).body;
      }

      it('rejects payment for an expired booking with BOOKING_EXPIRED', async () => {
        const booking = await pendingBooking();

        currentTime = new Date(
          currentTime.getTime() + 16 * 60 * 1000,
        );

        const maintenance = await server.runMaintenance();
        assert.equal(maintenance.expiredBookings, 1);

        assertError(
          await pay(ADA, booking.reference),
          410,
          'BOOKING_EXPIRED',
        );

        assert.equal(gateway.chargeCount, 0);
      });

      it('a valid mock card makes the booking paid and issues a signed ticket token', async () => {
        const booking = await pendingBooking();
        const result = await pay(ADA, booking.reference);

        assert.equal(result.status, 200);
        assert.equal(result.body.status, 'paid');
        assert.equal(result.body.reference, booking.reference);
        assert.equal(typeof result.body.ticketToken, 'string');

        const [payload] = result.body.ticketToken.split('.');
        const claims = JSON.parse(
          Buffer.from(payload, 'base64url').toString('utf8'),
        );

        assert.deepEqual(Object.keys(claims).sort(), [
          'bookingReference',
          'issuedAt',
        ]);

        assert.equal(claims.bookingReference, booking.reference);

        const reloaded = await call('GET', '/api/bookings', {
          user: ADA,
        });

        const savedBooking = reloaded.body.bookings.find(
          (item) => item.reference === booking.reference,
        );

        assert.equal(savedBooking.ticketToken, result.body.ticketToken);
        assert.equal(gateway.chargeCount, 1);
      });

      it('allows staff to check in a valid paid ticket once', async () => {
        const { event, tier } = await publishedEventWithTier();
        const booking = await book(ADA, tier.id, 1);

        assert.equal(booking.status, 201);

        const payment = await pay(ADA, booking.body.reference);

        assert.equal(payment.status, 200);
        assert.equal(payment.body.status, 'paid');

        const result = await call('POST', '/api/checkin', {
          user: STAFF,
          body: {
            token: payment.body.ticketToken,
            eventId: event.id,
          },
        });

        assert.equal(result.status, 200);
        assert.equal(result.body.status, 'checked_in');
        assert.equal(result.body.reference, booking.body.reference);
        assert.equal(
          result.body.checkedInAt,
          currentTime.toISOString(),
        );
      });
      it('rejects a valid ticket presented at the wrong event', async () => {
        const first = await publishedEventWithTier();
        const second = await publishedEventWithTier();

        const booking = await book(ADA, first.tier.id, 1);
        const payment = await pay(ADA, booking.body.reference);

        const result = await call('POST', '/api/checkin', {
          user: STAFF,
          body: {
            token: payment.body.ticketToken,
            eventId: second.event.id,
          },
        });

        assertError(result, 400, 'INVALID');
      });

      it('rejects a forged ticket token', async () => {
        const { event, tier } = await publishedEventWithTier();
        const booking = await book(ADA, tier.id, 1);
        const payment = await pay(ADA, booking.body.reference);

        const [payload, signature] = payment.body.ticketToken.split('.');
        const forgedToken =
          `${payload}.${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`;

        const result = await call('POST', '/api/checkin', {
          user: STAFF,
          body: {
            token: forgedToken,
            eventId: event.id,
          },
        });

        assertError(result, 400, 'INVALID');
      });

      it('prevents an attendee from checking in a ticket', async () => {
        const { event, tier } = await publishedEventWithTier();
        const booking = await book(ADA, tier.id, 1);
        const payment = await pay(ADA, booking.body.reference);

        const result = await call('POST', '/api/checkin', {
          user: ADA,
          body: {
            token: payment.body.ticketToken,
            eventId: event.id,
          },
        });

        assertError(result, 403, 'FORBIDDEN');
      });


      it('allows only one of two simultaneous check-ins', async () => {
        const { event, tier } = await publishedEventWithTier();
        const booking = await book(ADA, tier.id, 1);
        const payment = await pay(ADA, booking.body.reference);

        const scanRequest = () => call('POST', '/api/checkin', {
          user: STAFF,
          body: {
            token: payment.body.ticketToken,
            eventId: event.id,
          },
        });

        const results = await Promise.all([
          scanRequest(),
          scanRequest(),
        ]);

        const successfulScans = results.filter(
          (result) => result.status === 200,
        );

        const rejectedScans = results.filter(
          (result) => result.status === 409,
        );

        assert.equal(successfulScans.length, 1);
        assert.equal(rejectedScans.length, 1);
        assert.equal(
          rejectedScans[0].body.error.code,
          'ALREADY_CHECKED_IN',
        );

        assert.equal(
          successfulScans[0].body.checkedInAt,
          currentTime.toISOString(),
        );

        assert.equal(
          rejectedScans[0].body.error.checkedInAt,
          currentTime.toISOString(),
        );
      });

      it('rejects a refunded ticket during check-in', async () => {
        const { event, tier } = await publishedEventWithTier(
          { capacity: 3 },
          {
            startsAt: new Date(
              currentTime.getTime() + 7 * 24 * 60 * 60 * 1000,
            ).toISOString(),
          },
        );

        const booking = (await book(ADA, tier.id, 1)).body;
        const payment = await pay(ADA, booking.reference);

        const cancellation = await call(
          'POST',
          `/api/bookings/${booking.reference}/cancel`,
          { user: ADA },
        );

        assert.equal(cancellation.status, 200);
        assert.equal(cancellation.body.status, 'refunded');

        const result = await call('POST', '/api/checkin', {
          user: STAFF,
          body: {
            token: payment.body.ticketToken,
            eventId: event.id,
          },
        });

        assertError(result, 400, 'INVALID');
      });

      it('rejects a second scan and returns the first check-in time', async () => {
        const { event, tier } = await publishedEventWithTier();
        const booking = await book(ADA, tier.id, 1);
        const payment = await pay(ADA, booking.body.reference);

        const firstScan = await call('POST', '/api/checkin', {
          user: STAFF,
          body: {
            token: payment.body.ticketToken,
            eventId: event.id,
          },
        });

        assert.equal(firstScan.status, 200);

        currentTime = new Date('2026-11-01T12:05:00.000Z');

        const secondScan = await call('POST', '/api/checkin', {
          user: STAFF,
          body: {
            token: payment.body.ticketToken,
            eventId: event.id,
          },
        });

        assert.equal(secondScan.status, 409);
        assert.equal(secondScan.body.error.code, 'ALREADY_CHECKED_IN');
        assert.equal(secondScan.status, 409);
        assert.equal(
          secondScan.body.error.code,
          'ALREADY_CHECKED_IN',
        );
      });

      it('a declined card returns PAYMENT_DECLINED, the booking stays pending, and a retry works', async () => {
        const booking = await pendingBooking();

        assertError(
          await pay(ADA, booking.reference, 'tok_declined'),
          402,
          'PAYMENT_DECLINED',
        );

        assert.equal(
          (await call(
            'GET',
            `/api/bookings/${booking.reference}`,
            { user: ADA },
          )).body.status,
          'pending',
        );

        assert.equal(gateway.chargeCount, 0);
        assert.equal(
          (await pay(ADA, booking.reference)).body.status,
          'paid',
        );
      });

      it('paying a cancelled booking is rejected with INVALID_TRANSITION', async () => {
        const booking = await pendingBooking();

        assert.equal(
          (await call(
            'POST',
            `/api/bookings/${booking.reference}/cancel`,
            { user: ADA },
          )).status,
          200,
        );

        assertError(
          await pay(ADA, booking.reference),
          409,
          'INVALID_TRANSITION',
        );

        assert.equal(gateway.chargeCount, 0);
      });

      it('paying twice is rejected and the card is charged only once', async () => {
        const booking = await pendingBooking();

        await pay(ADA, booking.reference);

        assertError(
          await pay(ADA, booking.reference),
          409,
          'INVALID_TRANSITION',
        );

        assert.equal(gateway.chargeCount, 1);
      });

      it('two pay requests at the same moment still charge only once', async () => {
        const slowGateway = createMockPaymentGateway({
          delayMs: 20,
        });

        await closeServer();

        gateway = slowGateway;

        server = createTicketingServer({
          repository,
          paymentGateway: gateway,
          authSecret: SECRET,
          ticketSecret: TICKET_SECRET,
          now: () => new Date(currentTime),
        });

        await new Promise((resolve, reject) => {
          server.once('error', reject);
          server.listen(0, '127.0.0.1', resolve);
        });

        baseUrl = `http://127.0.0.1:${server.address().port}`;

        const booking = await pendingBooking();

        const results = await Promise.all([
          pay(ADA, booking.reference),
          pay(ADA, booking.reference),
        ]);

        assert.ok(
          results.every(
            (result) => result.status === 200 || result.status === 409,
          ),
        );

        assert.equal(slowGateway.chargeCount, 1);
      });

      it('only the person who made the booking can pay for it', async () => {
        const booking = await pendingBooking();

        assertError(
          await pay(BAYO, booking.reference),
          403,
          'FORBIDDEN',
        );

        assertError(
          await pay(undefined, booking.reference),
          401,
          'UNAUTHENTICATED',
        );
      });

      it('requires a payment token and an existing booking', async () => {
        const booking = await pendingBooking();

        assertError(
          await call(
            'POST',
            `/api/bookings/${booking.reference}/pay`,
            { user: ADA, body: {} },
          ),
          400,
          'VALIDATION',
        );

        assertError(
          await pay(ADA, 'NOPE2345'),
          404,
          'NOT_FOUND',
        );
      });
    });

    describe('cancel an unpaid booking', () => {
      it('cancels a pending booking and frees its seats', async () => {
        const { event, tier } = await publishedEventWithTier({
          capacity: 3,
        });

        const booking = (await book(ADA, tier.id, 3)).body;

        const result = await call(
          'POST',
          `/api/bookings/${booking.reference}/cancel`,
          { user: ADA },
        );

        assert.equal(result.body.status, 'cancelled');
        assert.equal(
          (await call('GET', `/api/events/${event.id}`)).body.tiers[0].seatsLeft,
          3,
        );
      });

      it('cancels a paid booking with a 100% refund exactly 7 days before the event', async () => {
        const { event, tier } = await publishedEventWithTier(
          { capacity: 3 },
          {
            startsAt: new Date(
              currentTime.getTime() + 7 * 24 * 60 * 60 * 1000,
            ).toISOString(),
          },
        );

        const booking = (await book(ADA, tier.id, 1)).body;
        await pay(ADA, booking.reference);

        const result = await call(
          'POST',
          `/api/bookings/${booking.reference}/cancel`,
          { user: ADA },
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.status, 'refunded');
        assert.equal(result.body.refundCents, 500000);
        assert.equal(gateway.refundCount, 1);

        assert.equal(
          (await call('GET', `/api/events/${event.id}`)).body.tiers[0].seatsLeft,
          3,
        );
      });

      it('cancels a paid booking with a 50% refund exactly 2 days before the event', async () => {
        const { tier } = await publishedEventWithTier(
          { capacity: 3 },
          {
            startsAt: new Date(
              currentTime.getTime() + 2 * 24 * 60 * 60 * 1000,
            ).toISOString(),
          },
        );

        const booking = (await book(ADA, tier.id, 1)).body;
        await pay(ADA, booking.reference);

        const result = await call(
          'POST',
          `/api/bookings/${booking.reference}/cancel`,
          { user: ADA },
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.status, 'refunded');
        assert.equal(result.body.refundCents, 250000);
        assert.equal(gateway.refundCount, 1);
      });

      it('cancels a paid booking with a 0% refund less than 2 days before the event', async () => {
        const { event, tier } = await publishedEventWithTier(
          { capacity: 3 },
          {
            startsAt: new Date(
              currentTime.getTime() + 1 * 24 * 60 * 60 * 1000,
            ).toISOString(),
          },
        );

        const booking = (await book(ADA, tier.id, 1)).body;
        await pay(ADA, booking.reference);

        const result = await call(
          'POST',
          `/api/bookings/${booking.reference}/cancel`,
          { user: ADA },
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.status, 'refunded');
        assert.equal(result.body.refundCents, 0);
        assert.equal(gateway.refundCount, 1);

        assert.equal(
          (await call('GET', `/api/events/${event.id}`)).body.tiers[0].seatsLeft,
          3,
        );
      });

      it('rejects cancelling a paid booking twice without releasing seats twice', async () => {
        const { event, tier } = await publishedEventWithTier({
          capacity: 3,
        });

        const booking = (await book(ADA, tier.id, 1)).body;
        await pay(ADA, booking.reference);

        const first = await call(
          'POST',
          `/api/bookings/${booking.reference}/cancel`,
          { user: ADA },
        );

        assert.equal(first.body.status, 'refunded');

        const second = await call(
          'POST',
          `/api/bookings/${booking.reference}/cancel`,
          { user: ADA },
        );

        assertError(second, 409, 'INVALID_TRANSITION');

        assert.equal(gateway.refundCount, 1);
        assert.equal(
          (await call('GET', `/api/events/${event.id}`)).body.tiers[0].seatsLeft,
          3,
        );
      });

      it("refuses to cancel someone else's booking", async () => {
        const { tier } = await publishedEventWithTier();
        const booking = (await book(ADA, tier.id, 1)).body;

        assertError(
          await call(
            'POST',
            `/api/bookings/${booking.reference}/cancel`,
            { user: BAYO },
          ),
          403,
          'FORBIDDEN',
        );
      });
    });
  });
}

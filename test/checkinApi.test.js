// The Build 9 routes over real HTTP: staff assignment, tickets, check-in,
// rate limits and security headers.

import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createTicketingServer } from '../src/server.js';
import { createManualClock, EVENT_STARTS_AT, REPOSITORIES, TICKET_SECRET } from './support/world.js';

const SECRET = 'test-secret-test-secret';

for (const [name, makeRepository] of Object.entries(REPOSITORIES)) {
  describe(`QR check-in over HTTP (${name} repository)`, () => {
    let server;
    let baseUrl;

    async function start(options = {}) {
      if (server) await new Promise((resolve) => server.close(resolve));
      server = createTicketingServer({
        repository: makeRepository(),
        authSecret: SECRET,
        ticketSecret: TICKET_SECRET,
        // A fixed clock far before the event, so these tests never go stale.
        clock: createManualClock('2026-06-01T12:00:00.000Z'),
        ...options,
      });
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      baseUrl = `http://127.0.0.1:${server.address().port}`;
    }

    beforeEach(() => start());
    after(async () => {
      if (server) await new Promise((resolve) => server.close(resolve));
    });

    async function call(method, path, { token, body } = {}) {
      const headers = {};
      if (token) headers.authorization = `Bearer ${token}`;
      if (body !== undefined) headers['content-type'] = 'application/json';
      const response = await fetch(`${baseUrl}${path}`, { method, headers, body: body && JSON.stringify(body) });
      return { status: response.status, headers: response.headers, body: await response.json() };
    }

    async function signUp(label, role) {
      const result = await call('POST', '/api/auth/signup', {
        body: { name: label, email: `${label}@example.com`, password: 'password123', role },
      });
      assert.equal(result.status, 201);
      return result.body;
    }

    const assertError = (result, status, code) => {
      assert.equal(result.status, status);
      assert.equal(result.body.error.code, code);
    };

    // An organizer with a published event, a staff member assigned to it, and a paid ticket.
    async function scene() {
      const organizer = await signUp('olu', 'organizer');
      const staff = await signUp('sam', 'staff');
      const ada = await signUp('ada', 'attendee');

      const event = (await call('POST', '/api/events', {
        token: organizer.token,
        body: { title: 'Lagos Tech Meetup', city: 'Lagos', startsAt: EVENT_STARTS_AT },
      })).body;
      const tier = (await call('POST', `/api/events/${event.id}/tiers`, {
        token: organizer.token,
        body: { name: 'General', priceCents: 500000, capacity: 10 },
      })).body;
      await call('POST', `/api/events/${event.id}/publish`, { token: organizer.token });
      await call('POST', `/api/events/${event.id}/staff`, { token: organizer.token, body: { email: 'sam@example.com' } });

      const booking = (await call('POST', '/api/bookings', { token: ada.token, body: { tierId: tier.id, quantity: 2 } })).body;
      await call('POST', `/api/bookings/${booking.reference}/pay`, { token: ada.token, body: { paymentToken: 'tok_success' } });
      const ticket = await call('GET', `/api/bookings/${booking.reference}/ticket`, { token: ada.token });
      return { organizer, staff, ada, event, tier, booking, ticket };
    }

    it('takes a ticket from payment to a staff scan, and rejects the second scan', async () => {
      const { staff, event, booking, ticket } = await scene();
      assert.equal(ticket.status, 200);
      assert.equal(ticket.body.reference, booking.reference);

      const scan = () => call('POST', '/api/checkin', { token: staff.token, body: { token: ticket.body.token, eventId: event.id } });
      const first = await scan();
      assert.equal(first.status, 200);
      assert.equal(first.body.quantity, 2);
      assert.ok(first.body.checkedInAt);

      const second = await scan();
      assertError(second, 409, 'ALREADY_CHECKED_IN');
      assert.ok(second.body.error.message.includes(first.body.checkedInAt));
      assert.deepEqual(Object.keys(second.body.error), ['code', 'message']);
    });

    it('rejects a forged code and a code for another event', async () => {
      const { staff, organizer, event, ticket } = await scene();
      const otherEvent = (await call('POST', '/api/events', {
        token: organizer.token,
        body: { title: 'Other', city: 'Abuja', startsAt: EVENT_STARTS_AT },
      })).body;
      await call('POST', `/api/events/${otherEvent.id}/staff`, { token: organizer.token, body: { email: 'sam@example.com' } });
      const scan = (token, eventId) => call('POST', '/api/checkin', { token: staff.token, body: { token, eventId } });

      assertError(await scan(`${ticket.body.token.slice(0, -2)}xx`, event.id), 400, 'INVALID_TICKET');
      assertError(await scan(ticket.body.token, otherEvent.id), 409, 'WRONG_EVENT');
    });

    it('lets only assigned staff check people in', async () => {
      const { ada, organizer, event, ticket } = await scene();
      const outsider = await signUp('outsider', 'staff');
      const body = { token: ticket.body.token, eventId: event.id };

      assertError(await call('POST', '/api/checkin', { body }), 401, 'UNAUTHENTICATED');
      assertError(await call('POST', '/api/checkin', { token: ada.token, body }), 403, 'FORBIDDEN');
      assertError(await call('POST', '/api/checkin', { token: organizer.token, body }), 403, 'FORBIDDEN');
      assertError(await call('POST', '/api/checkin', { token: outsider.token, body }), 403, 'FORBIDDEN');
    });

    it('rejects the code of a booking that was cancelled and refunded', async () => {
      const { staff, ada, event, booking, ticket } = await scene();
      assert.equal((await call('POST', `/api/bookings/${booking.reference}/cancel`, { token: ada.token })).status, 200);

      assertError(
        await call('POST', '/api/checkin', { token: staff.token, body: { token: ticket.body.token, eventId: event.id } }),
        409,
        'TICKET_CANCELLED',
      );
    });

    it('gives the ticket only to the owner of a paid booking', async () => {
      const { booking, tier } = await scene();
      const bayo = await signUp('bayo', 'attendee');
      const staff = await signUp('sue', 'staff');
      const pending = (await call('POST', '/api/bookings', { token: bayo.token, body: { tierId: tier.id, quantity: 1 } })).body;

      assertError(await call('GET', `/api/bookings/${booking.reference}/ticket`, { token: bayo.token }), 403, 'FORBIDDEN');
      assertError(await call('GET', `/api/bookings/${pending.reference}/ticket`, { token: bayo.token }), 409, 'INVALID_STATE');
      assertError(await call('GET', `/api/bookings/${booking.reference}/ticket`, { token: staff.token }), 403, 'FORBIDDEN');
      assertError(await call('GET', `/api/bookings/${booking.reference}/ticket`, {}), 401, 'UNAUTHENTICATED');
    });

    it("lets only an event's organizer assign staff, and staff see their events", async () => {
      const { organizer, staff, event } = await scene();
      const rival = await signUp('rival', 'organizer');
      const ada = await signUp('ada2', 'attendee');

      assertError(await call('POST', `/api/events/${event.id}/staff`, { token: rival.token, body: { email: 'sam@example.com' } }), 403, 'FORBIDDEN');
      assertError(await call('POST', `/api/events/${event.id}/staff`, { token: ada.token, body: { email: 'sam@example.com' } }), 403, 'FORBIDDEN');
      assertError(await call('POST', `/api/events/${event.id}/staff`, { token: organizer.token, body: { email: 'ada2@example.com' } }), 404, 'NOT_FOUND');

      const listed = await call('GET', `/api/events/${event.id}/staff`, { token: organizer.token });
      assert.deepEqual(listed.body.staff.map((member) => member.email), ['sam@example.com']);
      const mine = await call('GET', '/api/my/assignments', { token: staff.token });
      assert.deepEqual(mine.body.events.map((assigned) => assigned.id), [event.id]);
      assertError(await call('GET', '/api/my/assignments', { token: ada.token }), 403, 'FORBIDDEN');
    });

    it('limits login attempts per client with RATE_LIMITED and Retry-After', async () => {
      await start({ rateLimits: { login: { limit: 3, windowMs: 60_000 }, checkin: { limit: 60, windowMs: 60_000 } } });
      const login = () => call('POST', '/api/auth/login', { body: { email: 'nobody@example.com', password: 'wrong-password' } });

      for (let i = 0; i < 3; i += 1) assertError(await login(), 401, 'INVALID_CREDENTIALS');
      const limited = await login();

      assertError(limited, 429, 'RATE_LIMITED');
      assert.ok(Number(limited.headers.get('retry-after')) > 0);
    });

    it('limits check-in attempts per client, and only counts staff who are logged in', async () => {
      await start({ rateLimits: { login: { limit: 10, windowMs: 60_000 }, checkin: { limit: 2, windowMs: 60_000 } } });
      const staff = await signUp('sam', 'staff');
      const attempt = (token) => call('POST', '/api/checkin', { token, body: { token: 'x', eventId: 'e' } });

      for (let i = 0; i < 5; i += 1) assertError(await attempt(undefined), 401, 'UNAUTHENTICATED');
      assertError(await attempt(staff.token), 403, 'FORBIDDEN');
      assertError(await attempt(staff.token), 403, 'FORBIDDEN');
      assertError(await attempt(staff.token), 429, 'RATE_LIMITED');
    });

    describe('security headers', () => {
      async function headersOf(path, method = 'GET') {
        const response = await fetch(`${baseUrl}${path}`, { method });
        await response.arrayBuffer();
        return response.headers;
      }

      for (const [label, path] of [
        ['an API response', '/health'],
        ['an API error', '/api/nope'],
        ['a page', '/'],
        ['a missing page', '/missing.html'],
      ]) {
        it(`are set on ${label}, with a policy that allows no inline scripts`, async () => {
          const headers = await headersOf(path);

          const policy = headers.get('content-security-policy');
          assert.match(policy, /script-src 'self'(;|$)/);
          assert.ok(!policy.includes('unsafe-inline'));
          assert.equal(headers.get('x-content-type-options'), 'nosniff');
          assert.equal(headers.get('referrer-policy'), 'no-referrer');
        });
      }

      it('give only the docs page the looser policy it needs', async () => {
        for (const path of ['/docs', '/docs.html']) {
          const policy = (await headersOf(path)).get('content-security-policy');
          assert.match(policy, /cdn\.jsdelivr\.net/);
        }
        assert.ok(!(await headersOf('/index.html')).get('content-security-policy').includes('jsdelivr'));
      });
    });
  });
}

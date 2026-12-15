// Build 9: QR check-in (S14, S15).
// Runs against both repositories, like auth.test.js.

import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createTicketingServer } from '../src/server.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { signTicket } from '../src/lib/ticketToken.js';

const SECRET = 'test-secret-test-secret';
const TICKET_SECRET = 'ticket-secret-ticket-secret';

for (const [name, makeRepository] of Object.entries({ memory: createMemoryRepository, sqlite: createSqliteRepository })) {
  describe(`QR check-in (${name} repository)`, () => {
    let server;
    let baseUrl;

    beforeEach(async () => {
      if (server) await new Promise((resolve) => server.close(resolve));
      server = createTicketingServer({
        repository: makeRepository(),
        authSecret: SECRET,
        ticketSecret: TICKET_SECRET,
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

    async function call(method, path, { token, body } = {}) {
      const headers = {};
      if (token) headers.authorization = `Bearer ${token}`;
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
      assert.equal(result.body.error.code, code);
    };

    async function signUp(name, role) {
      const result = await call('POST', '/api/auth/signup', {
        body: { name, email: `${name}@example.com`, password: 'password-123', role },
      });
      assert.equal(result.status, 201);
      return result.body.token;
    }

    async function createPublishedEvent(organizer, title = 'Lagos Tech Meetup') {
      const event = await call('POST', '/api/events', {
        token: organizer,
        body: { title, city: 'Lagos', venue: 'Landmark Centre', startsAt: '2027-02-01T17:00:00Z' },
      });
      const tier = await call('POST', `/api/events/${event.body.id}/tiers`, {
        token: organizer,
        body: { name: 'General', priceCents: 500000, capacity: 10 },
      });
      await call('POST', `/api/events/${event.body.id}/publish`, { token: organizer });
      return { eventId: event.body.id, tierId: tier.body.id };
    }

    async function setup() {
      const organizer = await signUp('olu', 'organizer');
      const attendee = await signUp('ada', 'attendee');
      const { eventId, tierId } = await createPublishedEvent(organizer);
      return { organizer, attendee, eventId, tierId };
    }

    async function bookOnly(attendee, tierId) {
      const booking = await call('POST', '/api/bookings', { token: attendee, body: { tierId, quantity: 1 } });
      assert.equal(booking.status, 201);
      return booking.body.reference;
    }

    async function paidBooking(attendee, tierId) {
      const reference = await bookOnly(attendee, tierId);
      const paid = await call('POST', `/api/bookings/${reference}/pay`, {
        token: attendee,
        body: { paymentToken: 'tok_success' },
      });
      assert.equal(paid.status, 200);
      return reference;
    }

    async function ticketCode(attendee, reference) {
      const ticket = await call('GET', `/api/bookings/${reference}/ticket`, { token: attendee });
      assert.equal(ticket.status, 200);
      return ticket.body.code;
    }

    const scan = (organizer, eventId, code) =>
      call('POST', '/api/checkin', { token: organizer, body: { eventId, code } });

    describe('S14 scan a ticket at the door', () => {
      it('checks in a paid booking and records the time', async () => {
        const { organizer, attendee, eventId, tierId } = await setup();
        const reference = await paidBooking(attendee, tierId);
        const code = await ticketCode(attendee, reference);

        const result = await scan(organizer, eventId, code);
        assert.equal(result.status, 200);
        assert.equal(result.body.reference, reference);
        assert.equal(result.body.status, 'checked_in');
        assert.ok(!Number.isNaN(Date.parse(result.body.checkedInAt)));
      });

      it('rejects a code for a different event', async () => {
        const { organizer, attendee, tierId } = await setup();
        const other = await createPublishedEvent(organizer, 'Another Event');
        const code = await ticketCode(attendee, await paidBooking(attendee, tierId));
        assertError(await scan(organizer, other.eventId, code), 409, 'WRONG_EVENT');
      });

      it('rejects an attendee who tries to scan, and a caller who is not logged in', async () => {
        const { attendee, eventId, tierId } = await setup();
        const code = await ticketCode(attendee, await paidBooking(attendee, tierId));
        assertError(await scan(attendee, eventId, code), 403, 'FORBIDDEN');
        assertError(await scan(undefined, eventId, code), 401, 'UNAUTHENTICATED');
      });

      it('requires an event id and a code', async () => {
        const { organizer, eventId } = await setup();
        assertError(await scan(organizer, eventId, undefined), 400, 'VALIDATION');
        assertError(await scan(organizer, undefined, 'abc.def'), 400, 'VALIDATION');
      });
    });

    describe('S15 reject forged and repeated scans', () => {
      it('rejects a code signed with another secret', async () => {
        const { organizer, attendee, eventId, tierId } = await setup();
        const reference = await paidBooking(attendee, tierId);
        const forged = signTicket(reference, 'another-secret-another');
        assertError(await scan(organizer, eventId, forged), 400, 'INVALID_TICKET');
      });

      it('rejects a code whose payload was edited, and plain junk', async () => {
        const { organizer, attendee, eventId, tierId } = await setup();
        const code = await ticketCode(attendee, await paidBooking(attendee, tierId));
        const [, signature] = code.split('.');
        const edited = Buffer.from(JSON.stringify({ r: 'MADEUP99', iat: 1 })).toString('base64url');
        assertError(await scan(organizer, eventId, `${edited}.${signature}`), 400, 'INVALID_TICKET');
        for (const junk of ['', 'abc', 'a.b', 'a.b.c']) {
          assertError(await scan(organizer, eventId, junk), 400, 'INVALID_TICKET');        }
      });

      it('rejects a second scan as a duplicate and shows when it was first used', async () => {
        const { organizer, attendee, eventId, tierId } = await setup();
        const code = await ticketCode(attendee, await paidBooking(attendee, tierId));
        const first = await scan(organizer, eventId, code);
        assert.equal(first.status, 200);

        const second = await scan(organizer, eventId, code);
        assertError(second, 409, 'ALREADY_CHECKED_IN');
        assert.ok(second.body.error.message.includes(first.body.checkedInAt));
      });

      it('rejects the code of a booking that was cancelled and refunded', async () => {
        const { organizer, attendee, eventId, tierId } = await setup();
        const reference = await paidBooking(attendee, tierId);
        const code = await ticketCode(attendee, reference);

        const cancelled = await call('POST', `/api/bookings/${reference}/cancel`, { token: attendee });
        assert.equal(cancelled.status, 200);

        assertError(await scan(organizer, eventId, code), 409, 'TICKET_NOT_ACTIVE');
        assertError(
          await call('GET', `/api/bookings/${reference}/ticket`, { token: attendee }),
          409,
          'TICKET_NOT_ACTIVE',
        );
      });

      it('does not issue a ticket for a booking that is not paid yet', async () => {
        const { attendee, tierId } = await setup();
        const reference = await bookOnly(attendee, tierId);
        assertError(
          await call('GET', `/api/bookings/${reference}/ticket`, { token: attendee }),
          409,
          'TICKET_NOT_ACTIVE',
        );
      });

      it('admits exactly one person when two staff scan the same code at the same moment', async () => {
        const { organizer, attendee, eventId, tierId } = await setup();
        const code = await ticketCode(attendee, await paidBooking(attendee, tierId));

        const results = await Promise.all([scan(organizer, eventId, code), scan(organizer, eventId, code)]);
        assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
        const rejected = results.find((r) => r.status === 409);
        assert.equal(rejected.body.error.code, 'ALREADY_CHECKED_IN');
      });
    });

    describe('ticket codes', () => {
      it('only gives a ticket to the attendee who owns the booking', async () => {
        const { attendee, tierId } = await setup();
        const reference = await paidBooking(attendee, tierId);
        const stranger = await signUp('bayo', 'attendee');
        const result = await call('GET', `/api/bookings/${reference}/ticket`, { token: stranger });
        assert.ok([403, 404].includes(result.status));
      });

      it('holds only the booking reference and the issue time, no personal data', async () => {
        const { attendee, tierId } = await setup();
        const reference = await paidBooking(attendee, tierId);
        const code = await ticketCode(attendee, reference);
        const payload = JSON.parse(Buffer.from(code.split('.')[0], 'base64url').toString());
        assert.deepEqual(Object.keys(payload).sort(), ['iat', 'r']);
        assert.equal(payload.r, reference);
        assert.ok(!code.includes('ada@example.com'));
      });
    });
  });
}
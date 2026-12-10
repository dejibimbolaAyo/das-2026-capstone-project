// Build 11: ticket codes, check-in at the door, rate limiting and security headers.
// One test or more for every acceptance criterion of S14 and S15.
// Like the API tests, the suite runs once per repository.

import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createTicketingServer } from '../src/server.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { signTicket, verifyTicket } from '../src/lib/ticketToken.js';
import { createRateLimiter } from '../src/lib/rateLimit.js';
import { createCheckinService } from '../src/services/checkinService.js';
import { createShop } from './helpers/shop.js';

const TICKET_SECRET = 'ticket-secret-ticket-secret';

const expectCode = (code) => (error) => {
  assert.equal(error.code, code, `expected ${code}, got ${error.code}: ${error.message}`);
  return true;
};

describe('ticket codes', () => {
  it('round-trips the reference and holds nothing personal', () => {
    const code = signTicket('K7M2Q9XA', TICKET_SECRET, { now: () => 5_000 });
    assert.deepEqual(verifyTicket(code, TICKET_SECRET), { reference: 'K7M2Q9XA', issuedAt: 5 });
    assert.equal(code.split('.').length, 3);
  });

  it('rejects a code signed with another secret', () => {
    const code = signTicket('K7M2Q9XA', 'another-secret-another');
    assert.equal(verifyTicket(code, TICKET_SECRET), null);
  });

  it('rejects an edited reference (a forged ticket for someone else\'s booking)', () => {
    const [, issuedAt, signature] = signTicket('K7M2Q9XA', TICKET_SECRET).split('.');
    assert.equal(verifyTicket(`ZZZZZZZZ.${issuedAt}.${signature}`, TICKET_SECRET), null);
  });

  it('rejects an edited time, a cut signature and junk', () => {
    const [reference, issuedAt, signature] = signTicket('K7M2Q9XA', TICKET_SECRET).split('.');
    assert.equal(verifyTicket(`${reference}.${Number(issuedAt) + 1}.${signature}`, TICKET_SECRET), null);
    assert.equal(verifyTicket(`${reference}.${issuedAt}.${signature.slice(0, 10)}`, TICKET_SECRET), null);
    for (const junk of ['', 'abc', 'a.b', 'a.b.c', '...', undefined, null, 42, {}]) {
      assert.equal(verifyTicket(junk, TICKET_SECRET), null);
    }
  });

  it('refuses to sign with a short or missing secret', () => {
    assert.throws(() => signTicket('K7M2Q9XA', 'short'), TypeError);
    assert.throws(() => verifyTicket('a.b.c', undefined), TypeError);
  });
});

describe('rate limiter', () => {
  it('allows `max` attempts, refuses the next, and recovers when the window ends', () => {
    let time = 0;
    const attempt = createRateLimiter({ max: 3, windowMs: 1000, now: () => time });
    for (let i = 0; i < 3; i += 1) attempt('1.2.3.4');
    assert.throws(() => attempt('1.2.3.4'), expectCode('RATE_LIMITED'));
    assert.throws(() => attempt('1.2.3.4'), (error) => error.details.retryAfterSeconds === 1);
    attempt('5.6.7.8'); // another address has its own count
    time = 1000;
    attempt('1.2.3.4');
  });
});

for (const [name, makeRepository] of Object.entries({ memory: createMemoryRepository, sqlite: createSqliteRepository })) {
  describe(`check-in (${name} repository)`, () => {
    let shop;
    let checkin;
    let tier;
    let otherTier;
    let booking;
    let code;

    beforeEach(async () => {
      shop = createShop(makeRepository());
      checkin = createCheckinService({ repository: shop.repository, ticketSecret: TICKET_SECRET, now: shop.clock });
      tier = await shop.makeTier({ capacity: 5 });
      for (const staff of ['staff-1', 'staff-2']) {
        await shop.repository.insertUser({ id: staff, name: staff, email: `${staff}@example.com`, role: 'staff', passwordHash: 'x' });
        await shop.repository.assignStaff(tier.eventId, staff);
      }
      booking = await shop.paidBooking('ada', tier);
      code = (await checkin.issueTicket('ada', booking.reference)).code;
    });

    it('S14: checks a paid booking in and records the time', async () => {
      const result = await checkin.scan('staff-1', { eventId: tier.eventId, code });
      assert.equal(result.reference, booking.reference);
      assert.equal(result.checkedInAt, shop.clock().toISOString());
      const stored = await shop.repository.findBookingByReference(booking.reference);
      assert.equal(stored.status, 'checked_in');
      assert.equal(stored.checkedInAt, shop.clock().toISOString());
    });

    it('S14: rejects a code for a different event', async () => {
      otherTier = await shop.makeTier({ capacity: 5 });
      await shop.repository.assignStaff(otherTier.eventId, 'staff-1');
      await assert.rejects(checkin.scan('staff-1', { eventId: otherTier.eventId, code }), expectCode('WRONG_EVENT'));
      assert.equal((await shop.repository.findBookingByReference(booking.reference)).status, 'paid');
    });

    it('S14: staff not assigned to the event cannot scan it', async () => {
      await shop.repository.insertUser({ id: 'staff-3', name: 'staff-3', email: 'staff-3@example.com', role: 'staff', passwordHash: 'x' });
      await assert.rejects(checkin.scan('staff-3', { eventId: tier.eventId, code }), expectCode('FORBIDDEN'));
    });

    it('S15: rejects a forged (edited) code as invalid', async () => {
      const [, issuedAt, signature] = code.split('.');
      await assert.rejects(checkin.scan('staff-1', { eventId: tier.eventId, code: `AAAAAAAA.${issuedAt}.${signature}` }), expectCode('INVALID_TICKET'));
      await assert.rejects(checkin.scan('staff-1', { eventId: tier.eventId, code: 'made-up' }), expectCode('INVALID_TICKET'));
    });

    it('S15: a validly signed code for a booking that does not exist is invalid', async () => {
      const ghost = signTicket('NOSUCHAA', TICKET_SECRET);
      await assert.rejects(checkin.scan('staff-1', { eventId: tier.eventId, code: ghost }), expectCode('INVALID_TICKET'));
    });

    it('S15: rejects a second scan as a duplicate and shows when it was first used', async () => {
      const first = await checkin.scan('staff-1', { eventId: tier.eventId, code });
      shop.clock.advance(60_000);
      await assert.rejects(checkin.scan('staff-2', { eventId: tier.eventId, code }), (error) => {
        assert.equal(error.code, 'ALREADY_USED');
        assert.match(error.message, new RegExp(first.checkedInAt.replace(/[.]/g, '\\.')));
        return true;
      });
    });

    it('S15: the code of a cancelled or refunded booking is rejected', async () => {
      await shop.bookings.cancel('ada', booking.reference); // 30 days ahead: refunded
      assert.equal((await shop.repository.findBookingByReference(booking.reference)).status, 'refunded');
      await assert.rejects(checkin.scan('staff-1', { eventId: tier.eventId, code }), expectCode('TICKET_VOID'));

      const second = await shop.paidBooking('bayo', tier);
      const secondCode = (await checkin.issueTicket('bayo', second.reference)).code;
      shop.clock.advance(29.5 * 24 * 3600 * 1000); // inside 2 days: cancelled, no refund
      await shop.bookings.cancel('bayo', second.reference);
      assert.equal((await shop.repository.findBookingByReference(second.reference)).status, 'cancelled');
      await assert.rejects(checkin.scan('staff-1', { eventId: tier.eventId, code: secondCode }), expectCode('TICKET_VOID'));
    });

    it('a booking that was never paid has no ticket and its code is rejected', async () => {
      const pending = await shop.bookings.book('bayo', { tierId: tier.id, quantity: 1 });
      await assert.rejects(checkin.issueTicket('bayo', pending.reference), expectCode('INVALID_STATE'));
      const forged = signTicket(pending.reference, TICKET_SECRET);
      await assert.rejects(checkin.scan('staff-1', { eventId: tier.eventId, code: forged }), expectCode('TICKET_VOID'));
    });

    it('S15: two staff scanning the same code at the same moment: exactly one is admitted', async () => {
      const results = await Promise.allSettled([
        checkin.scan('staff-1', { eventId: tier.eventId, code }),
        checkin.scan('staff-2', { eventId: tier.eventId, code }),
        checkin.scan('staff-1', { eventId: tier.eventId, code }),
        checkin.scan('staff-2', { eventId: tier.eventId, code }),
      ]);
      const admitted = results.filter((result) => result.status === 'fulfilled');
      const rejected = results.filter((result) => result.status === 'rejected');
      assert.equal(admitted.length, 1);
      assert.equal(rejected.length, 3);
      for (const { reason } of rejected) assert.equal(reason.code, 'ALREADY_USED');
    });

    it('only the owner of a booking can get its ticket', async () => {
      await assert.rejects(checkin.issueTicket('bayo', booking.reference), expectCode('FORBIDDEN'));
      await assert.rejects(checkin.issueTicket('ada', 'NOSUCHAA'), expectCode('NOT_FOUND'));
    });

    it('a checked-in booking can no longer be cancelled', async () => {
      await checkin.scan('staff-1', { eventId: tier.eventId, code });
      await assert.rejects(shop.bookings.cancel('ada', booking.reference), expectCode('INVALID_TRANSITION'));
    });

    it('an organizer can assign staff for their own event only', async () => {
      await shop.repository.insertUser({ id: 'staff-9', name: 'staff-9', email: 'staff-9@example.com', role: 'staff', passwordHash: 'x' });
      await checkin.assignStaff('org-1', tier.eventId, { email: 'Staff-9@example.com' });
      assert.equal(await shop.repository.isStaffAssigned(tier.eventId, 'staff-9'), true);
      await assert.rejects(checkin.assignStaff('org-2', tier.eventId, { email: 'staff-9@example.com' }), expectCode('FORBIDDEN'));
      await assert.rejects(checkin.assignStaff('org-1', tier.eventId, { email: 'ada@example.com' }), expectCode('NOT_FOUND'));
    });
  });

  describe(`the door over HTTP (${name} repository)`, () => {
    let server;
    let baseUrl;
    const servers = [];

    async function start(options = {}) {
      server = createTicketingServer({
        repository: makeRepository(),
        authSecret: 'auth-secret-auth-secret',
        ticketSecret: TICKET_SECRET,
        ...options,
      });
      servers.push(server);
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
      });
      baseUrl = `http://127.0.0.1:${server.address().port}`;
    }

    after(async () => {
      for (const open of servers) await new Promise((resolve) => open.close(resolve));
    });

    async function call(method, path, { token, body } = {}) {
      const headers = {};
      if (token) headers.authorization = `Bearer ${token}`;
      if (body !== undefined) headers['content-type'] = 'application/json';
      const response = await fetch(`${baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: response.status, body: await response.json(), headers: response.headers };
    }
    const signUp = async (name, role) =>
      (await call('POST', '/api/auth/signup', { body: { name, email: `${name}@example.com`, password: 'password-123', role } })).body.token;

    it('the full path: publish, book, pay, get a QR code, staff scan it, a second scan is rejected', async () => {
      await start();
      const [organizer, attendee, staff] = await Promise.all([signUp('olu', 'organizer'), signUp('ada', 'attendee'), signUp('sam', 'staff')]);

      const event = (await call('POST', '/api/events', { token: organizer, body: { title: 'Gala', city: 'Lagos', startsAt: '2027-02-01T17:00:00Z' } })).body;
      const tier = (await call('POST', `/api/events/${event.id}/tiers`, { token: organizer, body: { name: 'General', priceCents: 500000, capacity: 5 } })).body;
      await call('POST', `/api/events/${event.id}/publish`, { token: organizer });

      const booked = await call('POST', '/api/bookings', { token: attendee, body: { tierId: tier.id, quantity: 1 } });
      // Not paid yet: no ticket.
      assert.equal((await call('GET', `/api/bookings/${booked.body.reference}/ticket`, { token: attendee })).status, 409);
      await call('POST', `/api/bookings/${booked.body.reference}/pay`, { token: attendee, body: { paymentToken: 'tok_success' } });
      const ticket = await call('GET', `/api/bookings/${booked.body.reference}/ticket`, { token: attendee });
      assert.equal(ticket.status, 200);
      assert.ok(!ticket.body.code.includes('ada'), 'no personal data in the code');

      // Staff are not assigned yet.
      assert.equal((await call('POST', '/api/checkin', { token: staff, body: { eventId: event.id, code: ticket.body.code } })).status, 403);
      assert.equal((await call('POST', `/api/events/${event.id}/staff`, { token: organizer, body: { email: 'sam@example.com' } })).status, 201);

      const assigned = await call('GET', '/api/my/staff-events', { token: staff });
      assert.deepEqual(assigned.body.events.map((e) => e.id), [event.id]);
      assert.equal((await call('GET', '/api/my/staff-events', { token: attendee })).status, 403);

      const scan = await call('POST', '/api/checkin', { token: staff, body: { eventId: event.id, code: ticket.body.code } });
      assert.equal(scan.status, 200);
      assert.equal(scan.body.reference, booked.body.reference);
      const again = await call('POST', '/api/checkin', { token: staff, body: { eventId: event.id, code: ticket.body.code } });
      assert.equal(again.status, 409);
      assert.equal(again.body.error.code, 'ALREADY_USED');
      const forged = await call('POST', '/api/checkin', { token: staff, body: { eventId: event.id, code: 'AAAAAAAA.1.AAAA' } });
      assert.equal(forged.status, 422);
      assert.equal(forged.body.error.code, 'INVALID_TICKET');
    });

    it('S14: an attendee account cannot scan a ticket (FORBIDDEN), and anonymous gets UNAUTHENTICATED', async () => {
      await start();
      const attendee = await signUp('ada', 'attendee');
      const asAttendee = await call('POST', '/api/checkin', { token: attendee, body: { eventId: 'x', code: 'x' } });
      assert.equal(asAttendee.status, 403);
      assert.equal(asAttendee.body.error.code, 'FORBIDDEN');
      assert.equal((await call('POST', '/api/checkin', { body: { eventId: 'x', code: 'x' } })).status, 401);
    });

    it('a staff account cannot get another person\'s ticket, and an attendee cannot assign staff', async () => {
      await start();
      const attendee = await signUp('ada', 'attendee');
      const staff = await signUp('sam', 'staff');
      assert.equal((await call('GET', '/api/bookings/ABCDEFGH/ticket', { token: staff })).status, 403);
      assert.equal((await call('POST', '/api/events/some-id/staff', { token: attendee, body: { email: 'sam@example.com' } })).status, 403);
    });

    it('limits login attempts per IP address with 429', async () => {
      await start({ loginLimit: 3 });
      for (let i = 0; i < 3; i += 1) {
        const result = await call('POST', '/api/auth/login', { body: { email: 'nobody@example.com', password: 'password-123' } });
        assert.equal(result.body.error.code, 'INVALID_CREDENTIALS');
      }
      const blocked = await call('POST', '/api/auth/login', { body: { email: 'nobody@example.com', password: 'password-123' } });
      assert.equal(blocked.status, 429);
      assert.equal(blocked.body.error.code, 'RATE_LIMITED');
    });

    it('tells a rate-limited caller how long to wait, in the Retry-After header', async () => {
      await start({ loginLimit: 1 });
      const send = () => fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'nobody@example.com', password: 'password-123' }),
      });
      await send();
      const blocked = await send();
      assert.equal(blocked.status, 429);
      const wait = Number(blocked.headers.get('retry-after'));
      assert.ok(Number.isInteger(wait) && wait >= 1 && wait <= 60, `Retry-After was ${blocked.headers.get('retry-after')}`);
      assert.equal((await blocked.json()).error.code, 'RATE_LIMITED');
    });

    it('limits check-in attempts per IP address with 429', async () => {
      await start({ checkinLimit: 2 });
      const staff = await signUp('sam', 'staff');
      const scan = () => call('POST', '/api/checkin', { token: staff, body: { eventId: 'nope', code: 'x' } });
      assert.equal((await scan()).status, 404);
      assert.equal((await scan()).status, 404);
      assert.equal((await scan()).status, 429);
    });

    it('sends security headers on API answers, pages and errors', async () => {
      await start();
      for (const path of ['/health', '/', '/api/nothing', '/js/api.js']) {
        const response = await fetch(`${baseUrl}${path}`);
        const policy = response.headers.get('content-security-policy');
        assert.ok(policy, `${path} has a CSP`);
        assert.match(policy, /script-src 'self'(;|$)/);
        assert.doesNotMatch(policy, /unsafe-inline/);
        assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
        assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
        await response.arrayBuffer();
      }
    });

    it('refuses to start when the ticket secret equals the login secret', () => {
      assert.throws(
        () => createTicketingServer({ repository: makeRepository(), authSecret: TICKET_SECRET, ticketSecret: TICKET_SECRET }),
        /different/,
      );
    });
  });
}

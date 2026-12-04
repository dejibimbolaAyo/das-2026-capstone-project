import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createTicketingServer } from '../src/server.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { signTicketToken, verifyTicketToken } from '../src/lib/ticketToken.js';

const AUTH_SECRET = 'test-auth-secret-for-checkin-tests';
const TICKET_SECRET = 'test-ticket-secret-that-is-separate-and-long';

describe('signed ticket tokens', () => {
  it('requires a separate ticket signing secret', () => {
    assert.throws(
      () => createTicketingServer({ repository: createMemoryRepository(), authSecret: AUTH_SECRET, ticketSecret: 'short' }),
      /at least 32 characters/,
    );
    assert.throws(
      () => createTicketingServer({ repository: createMemoryRepository(), authSecret: AUTH_SECRET, ticketSecret: AUTH_SECRET }),
      /different from AUTH_SECRET/,
    );
  });

  it('contains only a booking reference and issue time', () => {
    const token = signTicketToken('ABCDEFGH', TICKET_SECRET, { now: () => 1_000_000 });
    const claims = JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString());
    assert.deepEqual(claims, { reference: 'ABCDEFGH', iat: 1000 });
    assert.deepEqual(verifyTicketToken(token, TICKET_SECRET, { now: () => 1_000_000 }), claims);
  });

  it('rejects forged tokens, a different secret, and future issue times', () => {
    const token = signTicketToken('ABCDEFGH', TICKET_SECRET, { now: () => 1_000_000 });
    const [payload, signature] = token.split('.');
    const forgedPayload = Buffer.from(JSON.stringify({ reference: 'IJKLMNOP', iat: 1000 })).toString('base64url');
    assert.equal(verifyTicketToken(`${forgedPayload}.${signature}`, TICKET_SECRET, { now: () => 1_000_000 }), null);
    assert.equal(verifyTicketToken(token, 'another-ticket-secret-that-is-long-enough'), null);
    assert.equal(verifyTicketToken(payload + '.' + signature, TICKET_SECRET, { now: () => 999_000 }), null);
  });
});

describe('staff ticket check-in', () => {
  let repository;
  let server;
  let baseUrl;
  let organizerToken;
  let attendeeToken;
  let staffToken;
  let eventId;
  let tierId;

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

  async function signup(name, role) {
    const result = await call('POST', '/api/auth/signup', {
      body: { name, email: `${name}@example.com`, password: 'password-123', role },
    });
    assert.equal(result.status, 201);
    return result.body.token;
  }

  async function makePaidTicket() {
    const booking = await call('POST', '/api/bookings', {
      token: attendeeToken,
      body: { tierId, quantity: 1 },
    });
    assert.equal(booking.status, 201);
    const paid = await call('POST', `/api/bookings/${booking.body.reference}/pay`, {
      token: attendeeToken,
      body: { paymentToken: 'tok_success' },
    });
    assert.equal(paid.status, 200);
    const list = await call('GET', '/api/bookings', { token: attendeeToken });
    return { ...paid.body, ticketCode: list.body.bookings.find((item) => item.reference === paid.body.reference).ticketCode };
  }

  before(async () => {
    repository = createSqliteRepository();
    server = createTicketingServer({ repository, authSecret: AUTH_SECRET, ticketSecret: TICKET_SECRET });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    organizerToken = await signup('organizer', 'organizer');
    attendeeToken = await signup('attendee', 'attendee');
    staffToken = await signup('staff', 'staff');
    const event = await call('POST', '/api/events', {
      token: organizerToken,
      body: { title: 'Door Check', city: 'Lagos', startsAt: '2027-02-01T17:00:00Z' },
    });
    const tier = await call('POST', `/api/events/${event.body.id}/tiers`, {
      token: organizerToken,
      body: { name: 'General', priceCents: 500, capacity: 10 },
    });
    eventId = event.body.id;
    tierId = tier.body.id;
    await call('POST', `/api/events/${eventId}/publish`, { token: organizerToken });
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    repository?.close();
  });

  it('rejects an edited ticket code', async () => {
    const ticket = await makePaidTicket();
    const [payload, signature] = ticket.ticketCode.split('.');
    const edited = Buffer.from(JSON.stringify({ reference: 'ABCDEFGH', iat: 1 })).toString('base64url');
    const result = await call('POST', '/api/checkin', {
      token: staffToken,
      body: { code: `${edited}.${signature}`, eventId },
    });
    assert.equal(result.status, 400);
    assert.equal(result.body.error.code, 'INVALID_TICKET');
  });

  it('checks a paid ticket in once and reports the original scan time on repeats', async () => {
    const ticket = await makePaidTicket();
    const first = await call('POST', '/api/checkin', {
      token: staffToken,
      body: { code: ticket.ticketCode, eventId },
    });
    assert.equal(first.status, 200);
    assert.equal(first.body.status, 'checked_in');
    assert.ok(first.body.checkedInAt);

    const second = await call('POST', '/api/checkin', {
      token: staffToken,
      body: { code: ticket.ticketCode, eventId },
    });
    assert.equal(second.status, 409);
    assert.equal(second.body.error.code, 'ALREADY_CHECKED_IN');
    assert.equal(second.body.error.checkedInAt, first.body.checkedInAt);
  });

  it('rejects codes for cancelled bookings and for the wrong event', async () => {
    const ticket = await makePaidTicket();
    const booking = await repository.findBookingByReference(ticket.reference);
    await repository.updateBooking({ ...booking, status: 'cancelled', cancelledAt: new Date().toISOString() });
    const cancelled = await call('POST', '/api/checkin', {
      token: staffToken,
      body: { code: ticket.ticketCode, eventId },
    });
    assert.equal(cancelled.status, 400);
    assert.equal(cancelled.body.error.code, 'INVALID_TICKET');

    const otherEvent = await call('POST', '/api/checkin', {
      token: staffToken,
      body: { code: ticket.ticketCode, eventId: 'another-event' },
    });
    assert.equal(otherEvent.status, 400);
    assert.equal(otherEvent.body.error.code, 'INVALID_TICKET');
  });

  it('refuses check-in from an attendee account', async () => {
    const ticket = await makePaidTicket();
    const result = await call('POST', '/api/checkin', {
      token: attendeeToken,
      body: { code: ticket.ticketCode, eventId },
    });
    assert.equal(result.status, 403);
    assert.equal(result.body.error.code, 'FORBIDDEN');
  });

  it('admits only one of two simultaneous scans', async () => {
    const ticket = await makePaidTicket();
    const body = { code: ticket.ticketCode, eventId };
    const [first, second] = await Promise.all([
      call('POST', '/api/checkin', { token: staffToken, body }),
      call('POST', '/api/checkin', { token: staffToken, body }),
    ]);
    assert.deepEqual([first.status, second.status].sort(), [200, 409]);
    const rejected = first.status === 409 ? first : second;
    assert.equal(rejected.body.error.code, 'ALREADY_CHECKED_IN');
  });

  it('rate-limits login and check-in attempts per IP', async () => {
    const limitedServer = createTicketingServer({ repository, authSecret: AUTH_SECRET, ticketSecret: TICKET_SECRET });
    await new Promise((resolve, reject) => {
      limitedServer.once('error', reject);
      limitedServer.listen(0, '127.0.0.1', resolve);
    });
    const previousBaseUrl = baseUrl;
    baseUrl = `http://127.0.0.1:${limitedServer.address().port}`;
    let response;
    try {
      for (let attempt = 0; attempt < 10; attempt += 1) {
        response = await call('POST', '/api/auth/login', {
          body: { email: 'unknown@example.com', password: 'wrong-password' },
        });
        assert.equal(response.status, 401);
      }
      response = await call('POST', '/api/auth/login', {
        body: { email: 'unknown@example.com', password: 'wrong-password' },
      });
      assert.equal(response.status, 429);
      assert.equal(response.body.error.code, 'RATE_LIMITED');

      for (let attempt = 0; attempt < 30; attempt += 1) {
        response = await call('POST', '/api/checkin', {
          token: staffToken,
          body: { code: 'not-a-ticket', eventId },
        });
        assert.equal(response.status, 400);
      }
      response = await call('POST', '/api/checkin', {
        token: staffToken,
        body: { code: 'not-a-ticket', eventId },
      });
      assert.equal(response.status, 429);
      assert.equal(response.body.error.code, 'RATE_LIMITED');
    } finally {
      baseUrl = previousBaseUrl;
      await new Promise((resolve, reject) =>
        limitedServer.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});

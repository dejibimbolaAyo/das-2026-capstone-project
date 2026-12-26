import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createApp } from '../src/http/app.js';
import { MemoryRepository } from '../src/repositories/memory.js';
import { createDatabase } from '../src/db/connection.js';
import { SQLiteRepository } from '../src/repositories/sqlite.js';
import { signToken } from '../src/lib/token.js';
import { signTicketToken } from '../src/lib/ticketToken.js';

process.env.JWT_SECRET = randomBytes(32).toString('base64url');
process.env.TICKET_SECRET = randomBytes(32).toString('base64url');

const servers = [];

async function setupServer({ status = 'paid' } = {}) {
  const repository = new MemoryRepository();
  await repository.saveEvent({
    id: 'event-1',
    organizerId: 'organizer-1',
    title: 'Event One',
    city: 'Lagos',
    venue: 'Hall',
    startsAt: '2027-01-01T12:00:00.000Z',
    status: 'published',
  });
  await repository.saveTier({
    id: 'tier-1',
    eventId: 'event-1',
    name: 'General',
    priceCents: 1000,
    capacity: 1,
    sold: 1,
  });
  const booking = {
    id: 'booking-1',
    reference: 'BOOKING-1',
    userId: 'attendee-1',
    tierId: 'tier-1',
    quantity: 1,
    amountCents: 1000,
    status,
    createdAt: '2026-12-01T10:00:00.000Z',
  };
  await repository.saveBooking(booking);
  const server = createApp({ repository });
  servers.push(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    repository,
    code: signTicketToken(booking.reference),
    baseUrl: `http://127.0.0.1:${server.address().port}`,
  };
}

async function request(baseUrl, code, role = 'staff', eventId = 'event-1') {
  const token = signToken({
    id: `${role}-1`,
    email: `${role}@example.test`,
    role,
  });
  const response = await fetch(`${baseUrl}/api/checkin`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ code, eventId }),
  });
  return { status: response.status, body: await response.json() };
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) =>
    new Promise((resolve) => server.close(resolve))));
});

test('rejects forged codes, duplicate scans, cancelled bookings and non-staff users', async () => {
  const { baseUrl, code } = await setupServer();
  const [, signature] = code.split('.');
  const changedPayload = Buffer.from(JSON.stringify({
    bookingReference: 'OTHER-BOOKING',
    iat: Math.floor(Date.now() / 1000),
  })).toString('base64url');
  const forged = `${changedPayload}.${signature}`;

  const invalid = await request(baseUrl, forged);
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error.code, 'INVALID');

  const attendee = await request(baseUrl, code, 'attendee');
  assert.equal(attendee.status, 403);
  assert.equal(attendee.body.error.code, 'FORBIDDEN');

  const wrongEvent = await request(baseUrl, code, 'staff', 'event-2');
  assert.equal(wrongEvent.status, 400);
  assert.equal(wrongEvent.body.error.code, 'INVALID');

  const checkedIn = await request(baseUrl, code);
  assert.equal(checkedIn.status, 200);
  assert.equal(typeof checkedIn.body.checkedInAt, 'string');

  const duplicate = await request(baseUrl, code);
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error.code, 'DUPLICATE_CHECKIN');
  assert.match(duplicate.body.error.message, new RegExp(checkedIn.body.checkedInAt));

  const cancelled = await setupServer({ status: 'cancelled' });
  const rejected = await request(cancelled.baseUrl, cancelled.code);
  assert.equal(rejected.status, 409);
  assert.equal(rejected.body.error.code, 'INVALID_STATE');
});

test('two simultaneous SQLite check-ins admit exactly one scan', async () => {
  const database = createDatabase(':memory:');
  try {
    const repository = new SQLiteRepository(database);
    await repository.saveUser({
      id: 'organizer-1',
      email: 'organizer@example.test',
      passwordHash: 'hash',
      role: 'organizer',
    });
    await repository.saveEvent({
      id: 'event-1',
      organizerId: 'organizer-1',
      title: 'Event',
      city: 'Lagos',
      venue: 'Hall',
      startsAt: '2027-01-01T12:00:00.000Z',
      status: 'published',
    });
    await repository.saveTier({
      id: 'tier-1',
      eventId: 'event-1',
      name: 'General',
      priceCents: 1000,
      capacity: 1,
      sold: 1,
    });
    await repository.saveBooking({
      id: 'booking-1',
      reference: 'BOOKING-1',
      userId: 'organizer-1',
      tierId: 'tier-1',
      quantity: 1,
      amountCents: 1000,
      status: 'paid',
      createdAt: '2026-12-01T10:00:00.000Z',
    });

    const outcomes = await Promise.all([
      repository.checkInBooking('BOOKING-1', '2026-12-18T12:00:00.000Z'),
      repository.checkInBooking('BOOKING-1', '2026-12-18T12:00:00.001Z'),
    ]);

    assert.equal(outcomes.filter(Boolean).length, 1);
    assert.equal(outcomes.filter((result) => !result).length, 1);
    assert.ok((await repository.getBookingByReference('BOOKING-1')).checkedInAt);
  } finally {
    database.close();
  }
});

test('two simultaneous check-in requests admit exactly one scan', async () => {
  const { baseUrl, code } = await setupServer();
  const results = await Promise.all([
    request(baseUrl, code),
    request(baseUrl, code),
  ]);

  assert.equal(results.filter((result) => result.status === 200).length, 1);
  assert.equal(results.filter((result) => result.status === 409).length, 1);
  assert.equal(
    results.find((result) => result.status === 409).body.error.code,
    'DUPLICATE_CHECKIN',
  );
});

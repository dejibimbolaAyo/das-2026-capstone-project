import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { MemoryRepository } from '../src/repositories/memory.js';
import { BookingService } from '../src/services/bookingService.js';
import { verifyTicketToken, signTicketToken } from '../src/lib/ticketToken.js';

process.env.JWT_SECRET = randomBytes(32).toString('base64url');
process.env.TICKET_SECRET = randomBytes(32).toString('base64url');

test('ticket codes are signed and contain only the booking reference and issued-at time', async () => {
  const repository = new MemoryRepository();
  await repository.saveEvent({
    id: 'event-1',
    organizerId: 'organizer',
    title: 'Ticketed Event',
    city: 'Lagos',
    venue: 'Hall',
    startsAt: '2027-01-01T12:00:00.000Z',
    status: 'published',
  });
  await repository.saveTier({
    id: 'tier-1',
    eventId: 'event-1',
    name: 'General',
    priceCents: 500,
    capacity: 1,
    sold: 0,
  });
  const bookingService = new BookingService(
    repository,
    { async charge() { return { success: true }; } },
  );
  const booking = await bookingService.book('tier-1', 'attendee-1', 1);
  await bookingService.pay(booking.reference, 'attendee-1');

  const [paidBooking] = await bookingService.listForUser('attendee-1');
  const ticket = verifyTicketToken(paidBooking.ticketCode);
  assert.equal(ticket.bookingReference, booking.reference);
  assert.equal(Number.isSafeInteger(ticket.iat), true);
  assert.deepEqual(Object.keys(ticket).sort(), ['bookingReference', 'iat']);
});

test('forged ticket codes are rejected', () => {
  const validCode = signTicketToken('BOOKING-1');
  const [payload, signature] = validCode.split('.');
  const changedPayload = Buffer.from(JSON.stringify({
    bookingReference: 'BOOKING-2',
    iat: verifyTicketToken(validCode).iat,
  })).toString('base64url');

  assert.throws(
    () => verifyTicketToken(`${changedPayload}.${signature}`),
    { name: 'TicketTokenError' },
  );
});

test('ticket signing requires its own configured secret', () => {
  const previousSecret = process.env.TICKET_SECRET;
  delete process.env.TICKET_SECRET;
  try {
    assert.throws(() => signTicketToken('BOOKING-1'), /TICKET_SECRET is not configured/);
  } finally {
    process.env.TICKET_SECRET = previousSecret;
  }
});

test('ticket and login secrets cannot be the same value', () => {
  const previousSecret = process.env.TICKET_SECRET;
  process.env.TICKET_SECRET = process.env.JWT_SECRET;
  try {
    assert.throws(() => signTicketToken('BOOKING-1'), /must differ from JWT_SECRET/);
  } finally {
    process.env.TICKET_SECRET = previousSecret;
  }
});

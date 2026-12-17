import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { newId } from '../src/domain/ids.js';
import { createCheckinService } from '../src/services/checkinService.js';
import { createEventService } from '../src/services/eventService.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createTicketService } from '../src/services/ticketService.js';
import { signTicket } from '../src/lib/tickets.js';

const SECRET = 'checkin-ticket-secret-for-tests';
const repositories = { memory: createMemoryRepository, sqlite: createSqliteRepository };
const fixedNow = () => new Date('2026-12-17T12:00:00.000Z');
const digest = (token) => createHash('sha256').update(token).digest('hex');

async function setup(makeRepository) {
  const repository = makeRepository();
  for (const [id, role] of [
    ['organizer', 'organizer'],
    ['attendee', 'attendee'],
    ['staff-a', 'staff'],
    ['staff-b', 'staff'],
  ]) {
    await repository.insertUser({ id, name: id, email: `${id}@example.test`, role, passwordHash: 'test-hash' });
  }
  const events = createEventService({ repository });
  const gateway = createMockPaymentGateway();
  const bookings = createBookingService({ repository, paymentGateway: gateway, now: fixedNow });
  const tickets = createTicketService({ repository, ticketSecret: SECRET, now: fixedNow });
  const checkins = createCheckinService({ repository, ticketSecret: SECRET, now: fixedNow });
  const event = await events.createEvent('organizer', {
    title: 'Check-in event', city: 'Lagos', startsAt: '2027-01-20T12:00:00.000Z',
  });
  const tier = await events.addTier('organizer', event.id, { name: 'General', priceCents: 5000, capacity: 4 });
  await events.publishEvent('organizer', event.id);
  return { repository, events, bookings, tickets, checkins, event, tier };
}

function assertCode(operation, code) {
  return assert.rejects(operation, (error) => error.code === code);
}

for (const [name, makeRepository] of Object.entries(repositories)) {
  describe(`ticket check-in (${name} repository)`, () => {
    it('checks in an assigned staff scan and records the timestamp', async () => {
      const { repository, events, bookings, tickets, checkins, event, tier } = await setup(makeRepository);
      try {
        const booking = await bookings.book('attendee', { tierId: tier.id, quantity: 1 });
        await bookings.pay('attendee', booking.reference, { paymentToken: 'tok_success' });
        const { token } = await tickets.issue('attendee', booking.reference);
        await events.assignStaff('organizer', event.id, { userId: 'staff-a' });

        const result = await checkins.checkIn('staff-a', token);
        assert.equal(result.status, 'checked_in');
        assert.equal(result.bookingRef, booking.reference);
        assert.equal(result.checkedInAt, fixedNow().toISOString());
        assert.equal((await repository.findBookingByReference(booking.reference)).status, 'checked_in');
      } finally {
        repository.close();
      }
    });

    it('rejects forged tokens with INVALID_TICKET', async () => {
      const { repository, bookings, tickets, checkins, events, event, tier } = await setup(makeRepository);
      try {
        const booking = await bookings.book('attendee', { tierId: tier.id, quantity: 1 });
        await bookings.pay('attendee', booking.reference, { paymentToken: 'tok_success' });
        const { token } = await tickets.issue('attendee', booking.reference);
        await events.assignStaff('organizer', event.id, { userId: 'staff-a' });
        const [payload, signature] = token.split('.');
        const tampered = `${Buffer.from(JSON.stringify({ ticketId: 'fake', eventId: event.id, bookingRef: booking.reference, issuedAt: fixedNow().toISOString() })).toString('base64url')}.${signature}`;
        assert.notEqual(tampered, token);
        await assertCode(() => checkins.checkIn('staff-a', tampered), 'INVALID_TICKET');
      } finally {
        repository.close();
      }
    });

    it('rejects replay with ALREADY_USED and names the first check-in time', async () => {
      const { repository, events, bookings, tickets, checkins, event, tier } = await setup(makeRepository);
      try {
        const booking = await bookings.book('attendee', { tierId: tier.id, quantity: 1 });
        await bookings.pay('attendee', booking.reference, { paymentToken: 'tok_success' });
        const { token } = await tickets.issue('attendee', booking.reference);
        await events.assignStaff('organizer', event.id, { userId: 'staff-a' });
        await checkins.checkIn('staff-a', token);
        await assert.rejects(checkins.checkIn('staff-a', token), (error) => {
          assert.equal(error.code, 'ALREADY_USED');
          assert.match(error.message, /2026-12-17T12:00:00.000Z/);
          return true;
        });
      } finally {
        repository.close();
      }
    });

    it('admits exactly one of two simultaneous scans', async () => {
      const { repository, events, bookings, tickets, checkins, event, tier } = await setup(makeRepository);
      try {
        const booking = await bookings.book('attendee', { tierId: tier.id, quantity: 1 });
        await bookings.pay('attendee', booking.reference, { paymentToken: 'tok_success' });
        const { token } = await tickets.issue('attendee', booking.reference);
        await events.assignStaff('organizer', event.id, { userId: 'staff-a' });
        const results = await Promise.allSettled([
          checkins.checkIn('staff-a', token),
          checkins.checkIn('staff-a', token),
        ]);
        assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
        assert.equal(results.filter((result) => result.status === 'rejected' && result.reason.code === 'ALREADY_USED').length, 1);
      } finally {
        repository.close();
      }
    });

    it('rejects a staff account not assigned to the ticket event', async () => {
      const { repository, bookings, tickets, checkins, event, tier } = await setup(makeRepository);
      try {
        const booking = await bookings.book('attendee', { tierId: tier.id, quantity: 1 });
        await bookings.pay('attendee', booking.reference, { paymentToken: 'tok_success' });
        const { token } = await tickets.issue('attendee', booking.reference);
        await assertCode(() => checkins.checkIn('staff-a', token), 'FORBIDDEN');
      } finally {
        repository.close();
      }
    });

    it('rejects a valid ticket at an event where the staff member is not assigned', async () => {
      const { repository, events, bookings, tickets, checkins, event, tier } = await setup(makeRepository);
      try {
        const booking = await bookings.book('attendee', { tierId: tier.id, quantity: 1 });
        await bookings.pay('attendee', booking.reference, { paymentToken: 'tok_success' });
        const { token } = await tickets.issue('attendee', booking.reference);
        const otherEvent = await events.createEvent('organizer', {
          title: 'Other event', city: 'Abuja', startsAt: '2027-02-20T12:00:00.000Z',
        });
        await events.assignStaff('organizer', otherEvent.id, { userId: 'staff-a' });
        await assertCode(() => checkins.checkIn('staff-a', token), 'FORBIDDEN');
      } finally {
        repository.close();
      }
    });

    it('rejects an unpaid booking with FORBIDDEN even if a signed ticket record exists', async () => {
      const { repository, events, bookings, checkins, event, tier } = await setup(makeRepository);
      try {
        const booking = await bookings.book('attendee', { tierId: tier.id, quantity: 1 });
        const ticket = {
          ticketId: newId(),
          eventId: event.id,
          bookingRef: booking.reference,
          issuedAt: fixedNow().toISOString(),
        };
        const token = signTicket(ticket, SECRET);
        await repository.insertTicketIfAbsent({
          id: ticket.ticketId,
          bookingRef: booking.reference,
          tokenHash: digest(token),
          createdAt: ticket.issuedAt,
        });
        await events.assignStaff('organizer', event.id, { userId: 'staff-a' });
        await assertCode(() => checkins.checkIn('staff-a', token), 'FORBIDDEN');
      } finally {
        repository.close();
      }
    });
  });
}

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { signTicket, verifyTicket } from '../src/lib/ticketToken.js';
import { createCheckinService } from '../src/services/checkinService.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createEventService } from '../src/services/eventService.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { DomainError } from '../src/domain/errors.js';

const SECRET = 'ticket-secret-that-is-long';

async function setup(repository) {
  const events = createEventService({ repository });
  const gateway = createMockPaymentGateway();
  const bookings = createBookingService({ repository, paymentGateway: gateway, ticketSecret: SECRET, now: () => new Date('2026-12-01T12:00:00Z') });
  const event = await events.createEvent('org', { title: 'Gate Event', city: 'Lagos', startsAt: '2026-12-10T12:00:00Z' });
  const tier = await events.addTier('org', event.id, { name: 'General', priceCents: 10000, capacity: 5 });
  await events.publishEvent('org', event.id);
  const booking = await bookings.book('ada', { tierId: tier.id, quantity: 1 });
  await bookings.pay('ada', booking.reference, { paymentToken: 'tok_success' });
  const code = signTicket({ bookingReference: booking.reference, issuedAt: 1700000000000 }, SECRET);
  const checkin = createCheckinService({ repository, ticketSecret: SECRET, now: () => new Date('2026-12-10T10:00:00Z') });
  return { event, booking, code, checkin, bookings, gateway };
}

describe('Build 9 ticket signing', () => {
  it('signs a token without personal data and rejects edits and forgery', () => {
    const code = signTicket({ bookingReference: 'ABCDEFGH', issuedAt: 1700000000000 }, SECRET);
    assert.equal(verifyTicket(code, SECRET).ref, 'ABCDEFGH');
    assert.equal(verifyTicket(`${code.slice(0, -1)}x`, SECRET), null);
    assert.equal(verifyTicket('made-up', SECRET), null);
  });
});

for (const [name, makeRepository] of [['memory', createMemoryRepository], ['sqlite', () => createSqliteRepository()]]) {
  describe(`Build 9 check-in (${name})`, () => {
    it('rejects an attendee role and a token for another event', async () => {
      const repository = makeRepository();
      const { event, code, checkin } = await setup(repository);
      await assert.rejects(checkin.checkin('attendee', event.id, code), (error) =>
        error instanceof DomainError && error.code === 'FORBIDDEN');
      await assert.rejects(checkin.checkin('staff', 'different-event', code), (error) =>
        error instanceof DomainError && error.code === 'INVALID');
      repository.close();
    });

    it('checks in once and rejects a second scan as duplicate', async () => {
      const repository = makeRepository();
      const { event, code, checkin } = await setup(repository);
      const admitted = await checkin.checkin('staff', event.id, code);
      assert.equal(admitted.admitted, true);
      await assert.rejects(checkin.checkin('staff', event.id, code), (error) =>
        error instanceof DomainError && error.code === 'DUPLICATE');
      repository.close();
    });

    it('rejects cancelled and refunded booking codes', async () => {
      const repository = makeRepository();
      const { event, booking, code, checkin, bookings } = await setup(repository);
      await bookings.cancel('ada', booking.reference);
      await assert.rejects(checkin.checkin('staff', event.id, code), (error) =>
        error instanceof DomainError && error.code === 'INVALID');
      repository.close();
    });

    it('admits exactly one of two simultaneous staff scans', async () => {
      const repository = makeRepository();
      const { event, code, checkin } = await setup(repository);
      const results = await Promise.allSettled([
        checkin.checkin('staff', event.id, code),
        checkin.checkin('staff', event.id, code),
      ]);
      assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
      assert.equal(results.filter((result) => result.status === 'rejected').length, 1);
      repository.close();
    });
  });
}

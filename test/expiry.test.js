import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createBookingService } from '../src/services/bookingService.js';
import { createEventService } from '../src/services/eventService.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { runExpiry } from '../src/lib/jobs.js';

const repositories = { memory: createMemoryRepository, sqlite: createSqliteRepository };
const initialTime = new Date('2026-01-01T12:00:00.000Z');

function fakeClock() {
  let value = new Date(initialTime);
  return {
    now: () => new Date(value),
    set: (next) => { value = new Date(next); },
  };
}

async function setup(makeRepository, capacity = 2) {
  const repository = makeRepository();
  const clock = fakeClock();
  let releaseCount = 0;
  const originalRelease = repository.releaseSeats.bind(repository);
  repository.releaseSeats = async (...args) => {
    releaseCount += 1;
    return originalRelease(...args);
  };
  const events = createEventService({ repository });
  const bookings = createBookingService({ repository, paymentGateway: createMockPaymentGateway(), clock });
  const event = await events.createEvent('organizer', {
    title: 'Expiry event', city: 'Lagos', startsAt: '2026-01-20T12:00:00.000Z',
  });
  const tier = await events.addTier('organizer', event.id, { name: 'General', priceCents: 5000, capacity });
  await events.publishEvent('organizer', event.id);
  return { repository, clock, bookings, events, tier, releaseCount: () => releaseCount };
}

function assertDomainCode(operation, code) {
  return assert.rejects(operation, (error) => error.code === code);
}

for (const [name, makeRepository] of Object.entries(repositories)) {
  describe(`booking expiry (${name} repository)`, () => {
    it('expires only pending bookings older than ten minutes and releases seats exactly once', async () => {
      const { repository, clock, bookings, tier, releaseCount } = await setup(makeRepository);
      try {
        const pending = await bookings.book('ada', { tierId: tier.id, quantity: 1 });
        const paid = await bookings.book('bayo', { tierId: tier.id, quantity: 1 });
        await bookings.pay('bayo', paid.reference, { paymentToken: 'tok_success' });
        clock.set(new Date(initialTime.getTime() + 10 * 60 * 1000 + 1));

        assert.equal(await runExpiry(clock.now(), { bookingService: bookings }), 1);
        assert.equal((await bookings.getBooking('ada', pending.reference)).status, 'cancelled');
        assert.equal((await bookings.getBooking('bayo', paid.reference)).status, 'paid');
        assert.equal((await repository.findTier(tier.id)).sold, 1);
        assert.equal(releaseCount(), 1);

        assert.equal(await runExpiry(clock.now(), { bookingService: bookings }), 0);
        assert.equal(releaseCount(), 1);
        await assertDomainCode(
          () => bookings.pay('ada', pending.reference, { paymentToken: 'tok_success' }),
          'BOOKING_EXPIRED',
        );
      } finally {
        repository.close();
      }
    });

    it('concurrent paid cancellation refunds and releases the booking only once', async () => {
      const { repository, bookings, tier, releaseCount } = await setup(makeRepository, 1);
      try {
        const booking = await bookings.book('ada', { tierId: tier.id, quantity: 1 });
        await bookings.pay('ada', booking.reference, { paymentToken: 'tok_success' });
        const [first, second] = await Promise.all([
          bookings.cancel('ada', booking.reference),
          bookings.cancel('ada', booking.reference),
        ]);

        assert.equal(first.status, 'refunded');
        assert.equal(first.refundAmountCents, 5000);
        assert.deepEqual(second, first);
        assert.equal(releaseCount(), 1);
        assert.equal((await repository.findTier(tier.id)).sold, 0);
      } finally {
        repository.close();
      }
    });
  });
}

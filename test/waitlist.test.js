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

function assertDomainCode(operation, code) {
  return assert.rejects(operation, (error) => error.code === code);
}

async function setup(makeRepository) {
  const repository = makeRepository();
  const clock = fakeClock();
  const events = createEventService({ repository });
  const bookings = createBookingService({ repository, paymentGateway: createMockPaymentGateway(), clock });
  const event = await events.createEvent('organizer', {
    title: 'Waitlist event', city: 'Lagos', startsAt: '2030-01-01T12:00:00.000Z',
  });
  const tier = await events.addTier('organizer', event.id, { name: 'General', priceCents: 2500, capacity: 1 });
  await events.publishEvent('organizer', event.id);
  return { repository, clock, bookings, event, tier };
}

for (const [name, makeRepository] of Object.entries(repositories)) {
  describe(`waitlist offers (${name} repository)`, () => {
    it('holds a released seat, expires the first offer, and passes it FIFO to the next attendee', async () => {
      const { repository, clock, bookings, event, tier } = await setup(makeRepository);
      try {
        const initialBooking = await bookings.book('buyer', { tierId: tier.id, quantity: 1 });
        const firstEntry = await bookings.joinWaitlist('ada', event.id, tier.id, { quantity: 1 });
        const secondEntry = await bookings.joinWaitlist('bayo', event.id, tier.id, { quantity: 1 });
        assert.equal(firstEntry.position, 1);
        assert.equal(secondEntry.position, 2);

        await bookings.cancel('buyer', initialBooking.reference);
        const firstOffer = (await bookings.listMyWaitlistOffers('ada'))[0];
        assert.equal(firstOffer.status, 'offered');
        assert.equal((await repository.findTier(tier.id)).sold, 1, 'the offer reserves the released seat');
        assert.equal((await bookings.listMyWaitlistOffers('bayo')).length, 0);
        await assertDomainCode(() => bookings.acceptWaitlistOffer('bayo', firstOffer.id), 'FORBIDDEN');

        clock.set(firstOffer.expiresAt);
        await runExpiry(clock.now(), { bookingService: bookings });
        assert.equal((await bookings.listMyWaitlistOffers('ada'))[0].status, 'expired');
        const secondOffer = (await bookings.listMyWaitlistOffers('bayo'))[0];
        assert.equal(secondOffer.status, 'offered');
        await assertDomainCode(() => bookings.acceptWaitlistOffer('ada', firstOffer.id), 'OFFER_EXPIRED');

        const acceptedBooking = await bookings.acceptWaitlistOffer('bayo', secondOffer.id);
        assert.equal(acceptedBooking.status, 'pending');
        assert.equal(acceptedBooking.tierId, tier.id);
        assert.equal(acceptedBooking.quantity, 1);
        assert.equal((await repository.findTier(tier.id)).sold, 1);
        assert.equal((await bookings.listMyWaitlistOffers('bayo'))[0].status, 'accepted');
      } finally {
        repository.close();
      }
    });

    it('rejects joining before sellout and prevents duplicate active queue entries', async () => {
      const { repository, bookings, event, tier } = await setup(makeRepository);
      try {
        await assertDomainCode(() => bookings.joinWaitlist('ada', event.id, tier.id, { quantity: 1 }), 'NOT_SOLD_OUT');
        await bookings.book('buyer', { tierId: tier.id, quantity: 1 });
        await bookings.joinWaitlist('ada', event.id, tier.id, { quantity: 1 });
        await assertDomainCode(() => bookings.joinWaitlist('ada', event.id, tier.id, { quantity: 1 }), 'ALREADY_ON_WAITLIST');
      } finally {
        repository.close();
      }
    });
  });
}

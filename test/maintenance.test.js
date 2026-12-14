
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { createMemoryRepository } from '../src/repositories/memory.js';
import { createEventService } from '../src/services/eventService.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createWaitlistService } from '../src/services/waitlistService.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createMaintenanceJob } from '../src/jobs/maintenance.js';

async function setup() {
  const repository = createMemoryRepository();

  let currentTime = new Date('2026-11-01T10:00:00.000Z');
  const now = () => new Date(currentTime);

  const events = createEventService({ repository });
  const bookings = createBookingService({
    repository,
    paymentGateway: createMockPaymentGateway(),
    now,
  });
  const waitlist = createWaitlistService({
    repository,
    now,
    offerDurationMs: 10 * 60 * 1000,
  });

  const event = await events.createEvent('organizer-1', {
    title: 'Maintenance Test Event',
    city: 'Lagos',
    venue: 'Test Arena',
    startsAt: '2026-12-01T18:00:00.000Z',
  });

  const tier = await events.addTier('organizer-1', event.id, {
    name: 'Regular',
    priceCents: 5000,
    capacity: 1,
  });

  await events.publishEvent('organizer-1', event.id);

  const maintenance = createMaintenanceJob({
    repository,
    waitlistService: waitlist,
    now,
    bookingHoldMs: 15 * 60 * 1000,
  });

  return {
    repository,
    events,
    bookings,
    waitlist,
    tier,
    maintenance,
    setNow(value) {
      currentTime = new Date(value);
    },
  };
}

describe('maintenance job', () => {
  it('expires an old unpaid booking and offers its released seat to the waitlist', async () => {
    const {
      repository,
      bookings,
      waitlist,
      tier,
      maintenance,
      setNow,
    } = await setup();

    const booking = await bookings.book('attendee-1', {
      tierId: tier.id,
      quantity: 1,
    });

    await waitlist.join('attendee-2', {
      tierId: tier.id,
      quantity: 1,
    });

    setNow('2026-11-01T10:16:00.000Z');

    const result = await maintenance();

    const expiredBooking = await repository.findBookingByReference(
      booking.reference,
    );
    const offer = await repository.findActiveWaitlistOfferForTier(tier.id);
    const savedTier = await repository.findTier(tier.id);

    assert.equal(result.expiredBookings, 1);
    assert.equal(expiredBooking.status, 'expired');
    assert.equal(offer.entryId !== undefined, true);
    assert.equal(offer.status, 'offered');
    assert.equal(savedTier.sold, 1);

    // A second run must not expire or release the same booking again.
    const secondResult = await maintenance();

    assert.equal(secondResult.expiredBookings, 0);
    assert.equal((await repository.findTier(tier.id)).sold, 1);
  });

  it('expires an overdue waitlist offer and passes the seat to the next attendee', async () => {
    const {
      repository,
      waitlist,
      tier,
      maintenance,
      setNow,
    } = await setup();

    // Fill the tier so attendees can join the waitlist.
    assert.equal(await repository.reserveSeats(tier.id, 1), true);

    await waitlist.join('attendee-1', {
      tierId: tier.id,
      quantity: 1,
    });

    await waitlist.join('attendee-2', {
      tierId: tier.id,
      quantity: 1,
    });

    // Free one seat, which creates an offer for the first attendee.
    assert.equal(await repository.releaseSeats(tier.id, 1), true);

    const firstOffer = await waitlist.offerNext(tier.id);
    assert.equal(firstOffer.status, 'offered');

    setNow('2026-11-01T10:11:00.000Z');

    const result = await maintenance();

    const offers = await repository.listWaitlistOffersForUser('attendee-1');
    const nextOffer = await repository.findActiveWaitlistOfferForTier(tier.id);
    const savedTier = await repository.findTier(tier.id);

    assert.equal(result.expiredOffers, 1);
    assert.equal(offers[0].status, 'expired');
    assert.equal(nextOffer.status, 'offered');
    assert.equal(savedTier.sold, 1);

    // Re-running maintenance must not release the same offer's seats twice.
    const secondResult = await maintenance();

    assert.equal(secondResult.expiredOffers, 0);
    assert.equal((await repository.findTier(tier.id)).sold, 1);
  });
});

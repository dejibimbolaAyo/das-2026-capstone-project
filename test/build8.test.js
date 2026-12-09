import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculateRefund } from '../src/domain/refundPolicy.js';
import { DomainError } from '../src/domain/errors.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createWaitlistService } from '../src/services/waitlistService.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createEventService } from '../src/services/eventService.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { runMaintenance } from '../src/jobs/maintenance.js';

const NOW = new Date('2026-01-01T12:00:00Z');

async function setup({ capacity = 1 } = {}) {
  const repository = createMemoryRepository();
  const gateway = createMockPaymentGateway();
  const events = createEventService({ repository });
  const bookings = createBookingService({ repository, paymentGateway: gateway, now: () => NOW });
  const waitlists = createWaitlistService({ repository, now: () => NOW });
  const event = await events.createEvent('org', { title: 'Future Event', city: 'Lagos', startsAt: '2026-12-01T12:00:00Z' });
  const tier = await events.addTier('org', event.id, { name: 'General', priceCents: 10000, capacity });
  await events.publishEvent('org', event.id);
  return { repository, gateway, events, bookings, waitlists, event, tier };
}

describe('Build 8 refund policy', () => {
  it('refunds 100% exactly 7 days before and 6 days 23 hours', () => {
    assert.equal(calculateRefund({ amountCents: 10001, startsAt: '2026-01-08T12:00:00Z', now: NOW }), 10001);
    assert.equal(calculateRefund({ amountCents: 10001, startsAt: '2026-01-08T11:59:59Z', now: NOW }), 5000);
  });

  it('refunds 50% exactly 2 days before and 0% at 1 day 23 hours', () => {
    assert.equal(calculateRefund({ amountCents: 10001, startsAt: '2026-01-03T12:00:00Z', now: NOW }), 5000);
    assert.equal(calculateRefund({ amountCents: 10001, startsAt: '2026-01-03T11:59:59Z', now: NOW }), 0);
  });

  it('rejects cancellation after the event starts', () => {
    assert.throws(() => calculateRefund({ amountCents: 10000, startsAt: '2026-01-01T12:00:00Z', now: NOW }),
      (error) => error instanceof DomainError && error.code === 'EVENT_STARTED');
  });
});

describe('Build 8 waitlist and expiry', () => {
  it('adds sold-out waitlist users in order and offers A first', async () => {
    const { repository, bookings, waitlists, tier } = await setup({ capacity: 1 });
    await bookings.book('buyer', { tierId: tier.id, quantity: 1 });

    await waitlists.join('A', { tierId: tier.id, quantity: 1 });
    await waitlists.join('B', { tierId: tier.id, quantity: 1 });
    await assert.rejects(
      waitlists.join('A', { tierId: tier.id, quantity: 1 }),
      (error) => error instanceof DomainError && error.code === 'ALREADY_ON_WAITLIST',
    );

    const buyer = await repository.findBookingByReference((await repository.listBookingsForUser('buyer'))[0].reference);
    await bookings.cancel('buyer', buyer.reference);
    const offers = await repository.listWaitlistOffers(tier.id, 'offered');
    assert.equal(offers.length, 1);
    assert.equal(offers[0].userId, 'A');
  });

  it('passes an expired offer to the next person', async () => {
    const { repository, bookings, waitlists, tier } = await setup({ capacity: 1 });
    await bookings.book('buyer', { tierId: tier.id, quantity: 1 });
    await waitlists.join('A', { tierId: tier.id, quantity: 1 });
    await waitlists.join('B', { tierId: tier.id, quantity: 1 });

    const buyerBooking = (await repository.listBookingsForUser('buyer'))[0];
    await bookings.cancel('buyer', buyerBooking.reference);
    let offer = (await repository.listWaitlistOffers(tier.id, 'offered'))[0];
    assert.equal(offer.userId, 'A');

    const later = new Date(new Date(offer.expiresAt).getTime() + 1);
    await runMaintenance({ repository, now: later });
    offer = (await repository.listWaitlistOffers(tier.id, 'offered'))[0];
    assert.equal(offer.userId, 'B');
  });

  it('rejects an expired offer', async () => {
    const { repository, bookings, waitlists, tier } = await setup({ capacity: 1 });
    await bookings.book('buyer', { tierId: tier.id, quantity: 1 });
    await waitlists.join('A', { tierId: tier.id, quantity: 1 });
    const buyerBooking = (await repository.listBookingsForUser('buyer'))[0];
    await bookings.cancel('buyer', buyerBooking.reference);
    const offer = (await repository.listWaitlistOffers(tier.id, 'offered'))[0];

    await runMaintenance({ repository, now: new Date(new Date(offer.expiresAt).getTime() + 1) });
    await assert.rejects(
      waitlists.accept('A', offer.id),
      (error) => error instanceof DomainError && error.code === 'OFFER_EXPIRED',
    );
  });

  it('expires a pending hold and releases it once', async () => {
    const { repository, bookings, tier } = await setup({ capacity: 2 });
    const booking = await bookings.book('ada', { tierId: tier.id, quantity: 1 });
    const stored = await repository.findBookingByReference(booking.reference);
    await runMaintenance({ repository, now: new Date(new Date(stored.createdAt).getTime() + 10 * 60 * 1000 + 1) });

    assert.equal((await repository.findBookingByReference(booking.reference)).status, 'cancelled');
    assert.equal((await repository.findTier(tier.id)).sold, 0);
  });

  it('rejects a pay attempt after a hold has expired', async () => {
    const { repository, bookings, tier } = await setup({ capacity: 1 });
    const booking = await bookings.book('ada', { tierId: tier.id, quantity: 1 });
    const later = new Date(new Date(booking.createdAt).getTime() + 10 * 60 * 1000 + 1);
    await runMaintenance({ repository, now: later });
    await assert.rejects(
      bookings.pay('ada', booking.reference, { paymentToken: 'tok_success' }),
      (error) => error instanceof DomainError && error.code === 'BOOKING_EXPIRED',
    );
  });

  it('rejects joining a tier that still has seats', async () => {
    const { waitlists, tier } = await setup({ capacity: 2 });
    await assert.rejects(
      waitlists.join('ada', { tierId: tier.id, quantity: 1 }),
      (error) => error instanceof DomainError && error.code === 'NOT_SOLD_OUT',
    );
  });
});

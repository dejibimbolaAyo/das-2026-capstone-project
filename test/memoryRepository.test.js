import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryRepository } from '../src/repositories/memory.js';

describe('Memory repository', () => {
  it('transitions a booking and releases its seats exactly once', async () => {
    const repository = createMemoryRepository();

    await repository.insertEvent({
      id: 'event-1',
      organizerId: 'organizer-1',
      title: 'Test Event',
      city: 'Lagos',
      venue: 'Test Venue',
      startsAt: '2026-12-20T17:00:00Z',
      status: 'published',
    });

    await repository.insertTier({
      id: 'tier-1',
      eventId: 'event-1',
      name: 'General',
      priceCents: 500000,
      capacity: 3,
      sold: 0,
    });

    await repository.reserveSeats('tier-1', 2);

    const booking = {
      id: 'booking-1',
      reference: 'TEST1234',
      userId: 'user-1',
      eventId: 'event-1',
      tierId: 'tier-1',
      quantity: 2,
      amountCents: 1000000,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };

    await repository.insertBooking(booking);

    const cancelled = {
      ...booking,
      status: 'cancelled',
      cancelledAt: new Date().toISOString(),
    };

    const first = await repository.transitionBookingAndReleaseSeats(
      cancelled,
      'pending',
    );

    assert.equal(first.status, 'cancelled');
    assert.equal((await repository.findTier('tier-1')).sold, 0);

    const second = await repository.transitionBookingAndReleaseSeats(
      cancelled,
      'pending',
    );

    assert.equal(second, false);
    assert.equal((await repository.findTier('tier-1')).sold, 0);
  });

    it('offers seats in FIFO order, expires offers once, and accepts the next offer', async () => {
    const repository = createMemoryRepository();

    await repository.insertEvent({
      id: 'event-1',
      organizerId: 'organizer-1',
      title: 'Test Event',
      city: 'Lagos',
      startsAt: '2026-12-20T17:00:00Z',
      status: 'published',
    });

    await repository.insertTier({
      id: 'tier-1',
      eventId: 'event-1',
      name: 'General',
      priceCents: 500000,
      capacity: 2,
      sold: 2,
    });

    await repository.insertWaitlistEntry({
      id: 'entry-ada',
      tierId: 'tier-1',
      userId: 'ada',
      quantity: 1,
      status: 'waiting',
      createdAt: '2026-12-04T10:00:00.000Z',
    });

    await repository.insertWaitlistEntry({
      id: 'entry-tobi',
      tierId: 'tier-1',
      userId: 'tobi',
      quantity: 1,
      status: 'waiting',
      createdAt: '2026-12-04T10:01:00.000Z',
    });

    // Release one seat and offer it to the first attendee.
    assert.equal(await repository.releaseSeats('tier-1', 1), true);

    const firstOffer = await repository.offerNextWaitlistEntry('tier-1', {
      id: 'offer-ada',
      createdAt: '2026-12-04T10:02:00.000Z',
      expiresAt: '2026-12-04T10:07:00.000Z',
    });

    assert.equal(firstOffer.entry.userId, 'ada');
    assert.equal(firstOffer.offer.status, 'active');
    assert.equal((await repository.findTier('tier-1')).sold, 2);

    // Expire Ada's offer and release its reserved seat.
    const expiredTierId = await repository.expireWaitlistOffer(
      'offer-ada',
      new Date('2026-12-04T10:08:00.000Z'),
    );

    assert.equal(expiredTierId, 'tier-1');
    assert.equal((await repository.findTier('tier-1')).sold, 1);

    // A repeated expiry must not release the seat again.
    assert.equal(
      await repository.expireWaitlistOffer(
        'offer-ada',
        new Date('2026-12-04T10:09:00.000Z'),
      ),
      false,
    );

    assert.equal((await repository.findTier('tier-1')).sold, 1);

    // The next offer goes to Tobi.
    const secondOffer = await repository.offerNextWaitlistEntry('tier-1', {
      id: 'offer-tobi',
      createdAt: '2026-12-04T10:10:00.000Z',
      expiresAt: '2026-12-04T10:15:00.000Z',
    });

    assert.equal(secondOffer.entry.userId, 'tobi');

    const booking = {
      id: 'booking-tobi',
      reference: 'TOBI1234',
      userId: 'tobi',
      eventId: 'event-1',
      tierId: 'tier-1',
      quantity: 1,
      amountCents: 500000,
      status: 'pending',
      createdAt: '2026-12-04T10:11:00.000Z',
    };

    const accepted = await repository.acceptWaitlistOffer(
      'offer-tobi',
      'tobi',
      booking,
      new Date('2026-12-04T10:11:00.000Z'),
    );

    assert.equal(accepted.reference, 'TOBI1234');
    assert.equal(accepted.status, 'pending');
    assert.equal((await repository.findTier('tier-1')).sold, 2);

    const saved = await repository.findBookingByReference('TOBI1234');
    assert.equal(saved.userId, 'tobi');
  });
});

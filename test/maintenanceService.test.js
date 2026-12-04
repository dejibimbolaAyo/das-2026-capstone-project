import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createMaintenanceJob } from '../src/services/maintenanceService.js';
import { BOOKING_HOLD_DURATION_MS } from '../src/services/bookingService.js';

describe('maintenance job', () => {
  const currentTime = new Date('2026-12-04T14:00:00.000Z');

  it('expires pending bookings, releases seats, and processes expired offers', async () => {
    const expiredBooking = {
      reference: 'BOOKING-1',
      tierId: 'tier-1',
      status: 'pending',
      createdAt: new Date(
        currentTime.getTime() - BOOKING_HOLD_DURATION_MS,
      ).toISOString(),
    };

    const expiredOffer = { id: 'offer-1' };
    const transitioned = [];
    const offeredTiers = [];
    const expiredOffers = [];

    const repository = {
      async listExpiredPendingBookings(cutoff) {
        assert.equal(
          cutoff,
          new Date(currentTime.getTime() - BOOKING_HOLD_DURATION_MS).toISOString(),
        );
        return [expiredBooking];
      },

      async transitionBookingAndReleaseSeats(booking, expectedStatus) {
        transitioned.push({ booking, expectedStatus });
        return true;
      },

      async listExpiredWaitlistOffers(now) {
        assert.equal(now.getTime(), currentTime.getTime());
        return [expiredOffer];
      },
    };

    const seatService = {
      async offerNext(tierId) {
        offeredTiers.push(tierId);
      },

      async expireOffer(offerId) {
        expiredOffers.push(offerId);
        return true;
      },
    };

    const maintenance = createMaintenanceJob({
      repository,
      seatService,
      now: () => currentTime,
    });

    const result = await maintenance.run();

    assert.deepEqual(result, {
      expiredBookings: 1,
      expiredOffers: 1,
    });

    assert.equal(transitioned.length, 1);
    assert.equal(transitioned[0].expectedStatus, 'pending');
    assert.equal(transitioned[0].booking.status, 'expired');
    assert.equal(
      transitioned[0].booking.cancelledAt,
      currentTime.toISOString(),
    );

    assert.deepEqual(offeredTiers, ['tier-1']);
    assert.deepEqual(expiredOffers, ['offer-1']);
  });

  it('does not offer seats when a booking transition loses a race', async () => {
    let offerNextCalls = 0;
    let expireOfferCalls = 0;

    const repository = {
      async listExpiredPendingBookings() {
        return [{ reference: 'BOOKING-2', tierId: 'tier-2' }];
      },

      async transitionBookingAndReleaseSeats() {
        return false;
      },

      async listExpiredWaitlistOffers() {
        return [];
      },
    };

    const seatService = {
      async offerNext() {
        offerNextCalls += 1;
      },

      async expireOffer() {
        expireOfferCalls += 1;
        return true;
      },
    };

    const maintenance = createMaintenanceJob({
      repository,
      seatService,
      now: () => currentTime,
    });

    const result = await maintenance.run();

    assert.deepEqual(result, {
      expiredBookings: 0,
      expiredOffers: 0,
    });
    assert.equal(offerNextCalls, 0);
    assert.equal(expireOfferCalls, 0);
  });

  it('counts only waitlist offers successfully expired', async () => {
    const expiredOffers = [];
    const repository = {
      async listExpiredPendingBookings() {
        return [];
      },

      async listExpiredWaitlistOffers() {
        return [{ id: 'offer-1' }, { id: 'offer-2' }];
      },
    };

    const seatService = {
      async offerNext() {},
      async expireOffer(id) {
        expiredOffers.push(id);
        return id === 'offer-1';
      },
    };

    const maintenance = createMaintenanceJob({
      repository,
      seatService,
      now: () => currentTime,
    });

    const result = await maintenance.run();

    assert.deepEqual(result, {
      expiredBookings: 0,
      expiredOffers: 1,
    });
    assert.deepEqual(expiredOffers, ['offer-1', 'offer-2']);
  });
});

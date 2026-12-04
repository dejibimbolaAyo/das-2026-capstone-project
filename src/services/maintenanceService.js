import { BOOKING_HOLD_DURATION_MS } from './bookingService.js';

export function createMaintenanceJob({ repository, seatService, now = () => new Date() }) {
  async function run() {
    const currentTime = now();
    const cutoff = new Date(
      currentTime.getTime() - BOOKING_HOLD_DURATION_MS,
    ).toISOString();

    let expiredBookings = 0;
    let expiredOffers = 0;

    const bookings = await repository.listExpiredPendingBookings(cutoff);

    for (const booking of bookings) {
      const expired = {
        ...booking,
        status: 'expired',
        cancelledAt: currentTime.toISOString(),
      };

      const result = await repository.transitionBookingAndReleaseSeats(
        expired,
        'pending',
      );

      if (result) {
        expiredBookings += 1;
        await seatService.offerNext(booking.tierId);
      }
    }

    const offers = await repository.listExpiredWaitlistOffers(currentTime);

    for (const offer of offers) {
      if (await seatService.expireOffer(offer.id)) {
        expiredOffers += 1;
      }
    }

    return { expiredBookings, expiredOffers };
  }

  return { run };
}

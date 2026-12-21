import { BOOKING_HOLD_MS } from '../config.js';

export function createMaintenanceJob({
  repository,
  waitlistService,
  now = () => new Date(),
  bookingHoldMs = BOOKING_HOLD_MS,
}) {
  if (!repository) {
    throw new Error('Maintenance job requires a repository');
  }

  if (!waitlistService) {
    throw new Error('Maintenance job requires a waitlist service');
  }

  if (!Number.isFinite(bookingHoldMs) || bookingHoldMs < 0) {
    throw new Error('Booking hold time must be a non-negative number');
  }

  return async function runMaintenance() {
    const currentTime = new Date(now());
    const currentTimeIso = currentTime.toISOString();
    const cutoff = new Date(
      currentTime.getTime() - bookingHoldMs,
    ).toISOString();

    const results = {
      expiredBookings: 0,
      expiredOffers: 0,
      errors: [],
    };

    // Expire old unpaid bookings and release their reserved seats.
    const pendingBookings =
      await repository.listPendingBookingsBefore(cutoff);

    for (const booking of pendingBookings) {
      try {
        const expired =
          await repository.expirePendingBookingAndReleaseSeats(booking);

        if (expired) {
          results.expiredBookings += 1;
          await waitlistService.offerNext(booking.tierId);
        }
      } catch (error) {
        results.errors.push({
          type: 'booking',
          reference: booking.reference,
          message: error.message,
        });
      }
    }

    // Expire waitlist offers whose acceptance deadlines have passed.
    const expiredOffers =
      await repository.listExpiredWaitlistOffers(currentTimeIso);

    for (const offer of expiredOffers) {
      try {
        const expired =
          await repository.expireWaitlistOfferAndReleaseSeats(
            offer.id,
            currentTimeIso,
          );

        if (expired) {
          results.expiredOffers += 1;
          await waitlistService.offerNext(offer.tierId);
        }
      } catch (error) {
        results.errors.push({
          type: 'waitlist_offer',
          id: offer.id,
          message: error.message,
        });
      }
    }

    return results;
  };
}
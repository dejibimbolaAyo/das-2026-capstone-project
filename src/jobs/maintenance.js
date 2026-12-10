
import { systemClock } from '../lib/clock.js';
import { BOOKING_HOLD_MS } from '../config.js';
import {
  expireWaitlistOffers,
  offerNextOnWaitlist,
} from '../services/waitlistService.js';

function getBookingExpiryTime(booking) {
  if (booking.expiresAt) {
    return new Date(booking.expiresAt).getTime();
  }

  // Support older bookings that do not have an expiresAt property.
  const createdAt = new Date(booking.createdAt).getTime();

  if (!Number.isFinite(createdAt)) {
    return NaN;
  }

  return createdAt + BOOKING_HOLD_MS;
}

export async function runMaintenance(repository, clock = systemClock) {
  const now = clock.now();
  const bookings = await repository.listBookings();

  let expiredBookings = 0;

  for (const booking of bookings) {
    if (booking.status !== 'pending' || booking.expiredAt) {
      continue;
    }

    const expiresAt = getBookingExpiryTime(booking);

    if (!Number.isFinite(expiresAt) || expiresAt > now.getTime()) {
      continue;
    }

    try {
      const cancelled = await repository.cancelBookingAtomically(
        booking.reference,
        { expiredAt: now.toISOString() }
      );

      if (cancelled) {
        expiredBookings += 1;

        await offerNextOnWaitlist(
          repository,
          cancelled.tierId,
          clock
        );
      }
    } catch (error) {
      // Another operation may already have cancelled or removed it.
      if (
        !['BOOKING_NOT_CANCELLABLE', 'BOOKING_NOT_FOUND'].includes(
          error.message
        )
      ) {
        throw error;
      }
    }
  }

  const expiredOffers = await expireWaitlistOffers(repository, clock);

  return { expiredBookings, expiredOffers };
}

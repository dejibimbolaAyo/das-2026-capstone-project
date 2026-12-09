import { expireWaitlistOffersForAllTiers, offerNextWaitlistSeat } from '../services/seatService.js';

export const HOLD_MS = 10 * 60 * 1000;

export async function expirePendingBookings({ repository, now = () => new Date(), holdMs = HOLD_MS }) {
  const currentTime = now instanceof Date ? now : now();
  const current = currentTime instanceof Date ? currentTime : new Date(currentTime);
  const cutoff = new Date(current.getTime() - holdMs).toISOString();
  const bookings = await repository.listPendingBookingsOlderThan(cutoff);

  let expired = 0;
  for (const booking of bookings) {
    const transitioned = await repository.transitionBooking?.(booking.reference, 'pending', {
      status: 'cancelled',
      cancelledAt: current.toISOString(),
    });
    if (transitioned === false) continue;
    if (await repository.releaseSeats(booking.tierId, booking.quantity)) {
      expired += 1;
      await offerNextWaitlistSeat({ repository, tierId: booking.tierId, quantity: booking.quantity, now: current });
    }
  }
  return expired;
}

export async function runMaintenance({ repository, now = () => new Date(), holdMs = HOLD_MS, offerMs = 15 * 60 * 1000 }) {
  const expiredBookings = await expirePendingBookings({ repository, now, holdMs });
  await expireWaitlistOffersForAllTiers({ repository, now, offerMs });
  return { expiredBookings };
}

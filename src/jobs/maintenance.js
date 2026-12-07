const DEFAULT_HOLD_MS = 10 * 60 * 1000;

export async function runMaintenance({
  repository,
  waitlistService,
  now = () => new Date(),
}) {
  const current = new Date(now());
  const nowIso = current.toISOString();
  const expiredOffers = await waitlistService.expireOffers();
  const bookings = await repository.listExpiredPendingBookings(nowIso);
  let expiredBookings = 0;

  for (const booking of bookings) {
    const cancelled = {
      ...booking,
      status: 'cancelled',
      cancelledAt: nowIso,
      holdUntil: null,
    };
    const updated = await repository.updateBooking(cancelled, 'pending');
    if (!updated) continue;
    await repository.releaseSeats(booking.tierId, booking.quantity);
    await waitlistService.offerNext(booking.tierId);
    expiredBookings += 1;
  }

  return { expiredOffers, expiredBookings };
}

export function startMaintenance({ repository, waitlistService, intervalMs = 30_000, now }) {
  const timer = setInterval(() => {
    runMaintenance({ repository, waitlistService, now }).catch((error) => {
      // A failed maintenance pass is retried on the next interval.
      console.error('Booking maintenance failed:', error);
    });
  }, intervalMs);
  timer.unref?.();
  return { stop: () => clearInterval(timer) };
}

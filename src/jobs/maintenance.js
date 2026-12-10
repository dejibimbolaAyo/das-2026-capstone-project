// Build 10: the housekeeping job. It runs on a timer in the real server, and
// tests call it directly (after moving a fake clock), so nothing here sleeps.
//
//   1. Unpaid bookings older than the hold time are cancelled and their seats
//      go back (and on to the waitlist).
//   2. Waitlist offers nobody answered in time expire, and the seats pass to
//      the next person in line.
//
// It is safe to run twice in a row: every step is a compare-and-set, so the
// second run finds nothing left to do.

export async function runMaintenance({ repository, bookingService, seatService, now = () => new Date() }) {
  const expiredBookings = await bookingService.expireOldPendingBookings();

  let expiredOffers = 0;
  for (const entry of await repository.listOffersExpiredBefore(now().toISOString())) {
    if (await seatService.expireOffer(entry)) expiredOffers += 1;
  }
  return { expiredBookings, expiredOffers };
}

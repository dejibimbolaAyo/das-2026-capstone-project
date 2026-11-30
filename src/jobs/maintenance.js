export function createMaintenance({ repository, waitlistService, now = () => new Date(), holdSeconds = 10 * 60 }) {
  return {
    async run() {
      const current = now();
      const cutoff = new Date(current.getTime() - holdSeconds * 1000).toISOString();
      const pending = await repository.listPendingBookings();
      for (const booking of pending) {
        if (booking.createdAt <= cutoff) {
          await repository.releaseSeats(booking.tierId, booking.quantity);
          await repository.updateBooking({
            ...booking,
            status: 'cancelled',
            cancelledAt: current.toISOString(),
          });
          await waitlistService.offerNext(booking.tierId);
        }
      }
      await waitlistService.expireOffers();
      return { releasedPending: pending.filter((booking) => booking.createdAt <= cutoff).length };
    },
  };
}

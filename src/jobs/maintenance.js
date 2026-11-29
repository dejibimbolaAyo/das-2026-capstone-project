// Housekeeping that has to happen without anyone asking: unpaid bookings run
// out of time, and waitlist offers nobody accepted pass to the next person.
// Tests call run() directly; the server calls it on a timer.

export function createMaintenanceJob({ bookingService, waitlistService }) {
  let timer;

  async function run() {
    const expiredBookings = await bookingService.expireUnpaidBookings();
    const expiredOffers = await waitlistService.expireOverdueOffers();
    return { expiredBookings, expiredOffers };
  }

  return {
    run,

    start(intervalMs) {
      timer = setInterval(() => {
        run().catch((error) => console.error('Maintenance job failed:', error));
      }, intervalMs);
      // The timer alone must not keep the process alive.
      timer.unref();
    },

    stop() {
      clearInterval(timer);
    },
  };
}

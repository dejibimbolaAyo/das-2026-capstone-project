// Giving seats back, and offering freed seats to the waitlist.
//
// An offer holds its seats: they are reserved for the person at the front of
// the line with the same atomic step that books a seat, so nobody else can
// take them while the offer is open.

import { OFFER_MINUTES } from '../config.js';
import { systemClock } from '../lib/clock.js';

const MINUTE_MS = 60_000;

export function createSeatService({ repository, clock = systemClock, offerMinutes = OFFER_MINUTES }) {
  // Strictly first in, first out: only the person at the front is considered.
  // If they want more seats than are free, nobody behind them jumps the line.
  async function offerFreedSeats(tierId) {
    for (;;) {
      const entry = await repository.findFirstWaitingEntry(tierId);
      if (!entry || !(await repository.reserveSeats(tierId, entry.quantity))) return;

      const offeredAt = clock.now();
      const offered = await repository.transitionWaitlistEntry('waiting', {
        ...entry,
        status: 'offered',
        offeredAt: offeredAt.toISOString(),
        offerExpiresAt: new Date(offeredAt.getTime() + offerMinutes * MINUTE_MS).toISOString(),
      });
      // Another request made this offer first: give back what we reserved.
      if (!offered) await repository.releaseSeats(tierId, entry.quantity);
    }
  }

  return {
    offerFreedSeats,

    async release(tierId, quantity) {
      await repository.releaseSeats(tierId, quantity);
      await offerFreedSeats(tierId);
    },
  };
}

// Build 10: the one place that gives seats back, and passes them on.
//
// Seats come back in three ways: a cancelled or refunded booking, an unpaid
// booking that expired, and a waitlist offer that was not answered. All three
// call freeSeats(). That is the point: "give the seats back, then offer them
// to the next person" lives in ONE function, so the rule cannot drift apart.
//
// A waitlist offer HOLDS the seats. They are taken out of the tier (sold goes
// up) the moment the offer is made, so nobody else can book them while the
// person decides.

import { MINUTE } from '../lib/clock.js';

export function createSeatService({ repository, offerMinutes = 15, now = () => new Date() }) {
  // Offer seats to the people in line, first come first served.
  // If the first person wants more seats than are free, we stop: nobody jumps ahead.
  async function offerToWaitlist(tierId) {
    for (;;) {
      const [first] = await repository.listWaitingForTier(tierId);
      if (!first) return;
      if (!(await repository.reserveSeats(tierId, first.quantity))) return;

      const offeredAt = now();
      const won = await repository.transitionWaitlistEntry(first.id, 'waiting', {
        status: 'offered',
        offeredAt: offeredAt.toISOString(),
        offerExpiresAt: new Date(offeredAt.getTime() + offerMinutes * MINUTE).toISOString(),
      });
      // Someone else changed this entry while we worked: give the seats back
      // and look at the line again.
      if (!won) await repository.releaseSeats(tierId, first.quantity);
    }
  }

  return {
    offerToWaitlist,

    // Give seats back ONCE, then offer them on. Callers must already have won a
    // compare-and-set on the booking or entry, so this runs once per release.
    async freeSeats(tierId, quantity) {
      await repository.releaseSeats(tierId, quantity);
      await offerToWaitlist(tierId);
    },

    // An offer nobody answered: the seats go back, and on to the next person.
    async expireOffer(entry) {
      const won = await repository.transitionWaitlistEntry(entry.id, 'offered', {
        status: 'expired',
        offeredAt: entry.offeredAt,
        offerExpiresAt: entry.offerExpiresAt,
      });
      if (won) await this.freeSeats(entry.tierId, entry.quantity);
      return won;
    },
  };
}

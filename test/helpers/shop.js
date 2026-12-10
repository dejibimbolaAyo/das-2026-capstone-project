// Build 10 test helper: a small shop wired up with a fake clock, so a test can
// say "move 8 days forward" in one line.

import { createFakeClock, DAY } from '../../src/lib/clock.js';
import { createMockPaymentGateway } from '../../src/lib/mockPaymentGateway.js';
import { createBookingService } from '../../src/services/bookingService.js';
import { createEventService } from '../../src/services/eventService.js';
import { createSeatService } from '../../src/services/seatService.js';
import { createWaitlistService } from '../../src/services/waitlistService.js';
import { runMaintenance } from '../../src/jobs/maintenance.js';

export const NOW = '2026-11-01T09:00:00Z';

export function createShop(repository, { holdMinutes = 10, offerMinutes = 15 } = {}) {
  const clock = createFakeClock(NOW);
  const gateway = createMockPaymentGateway();
  const seats = createSeatService({ repository, offerMinutes, now: clock });
  const events = createEventService({ repository, seatService: seats, now: clock });
  const bookings = createBookingService({ repository, paymentGateway: gateway, seatService: seats, holdMinutes, now: clock });
  const waitlist = createWaitlistService({ repository, seatService: seats, bookingService: bookings, now: clock });

  // A published event that starts `startsInDays` from the clock's "now".
  async function makeTier({ startsInDays = 30, capacity = 2, priceCents = 10000 } = {}) {
    const startsAt = new Date(clock().getTime() + startsInDays * DAY).toISOString();
    const event = await events.createEvent('org-1', { title: 'Debug Night', city: 'Lagos', startsAt });
    const tier = await events.addTier('org-1', event.id, { name: 'General', priceCents, capacity });
    await events.publishEvent('org-1', event.id);
    return tier;
  }

  async function paidBooking(user, tier, quantity = 1) {
    const booking = await bookings.book(user, { tierId: tier.id, quantity });
    return bookings.pay(user, booking.reference, { paymentToken: 'tok_success' });
  }

  const sold = async (tier) => (await repository.findTier(tier.id)).sold;
  const runJob = () => runMaintenance({ repository, bookingService: bookings, seatService: seats, now: clock });

  return { repository, clock, gateway, events, seats, bookings, waitlist, makeTier, paidBooking, sold, runJob };
}

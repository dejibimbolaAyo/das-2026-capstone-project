// Shared setup for the Build 8 tests: a published event with one tier, the
// services wired together, and a clock the test moves by hand.

import { createMaintenanceJob } from '../../src/jobs/maintenance.js';
import { createMockPaymentGateway } from '../../src/lib/mockPaymentGateway.js';
import { createMemoryRepository } from '../../src/repositories/memory.js';
import { createSqliteRepository } from '../../src/repositories/sqlite.js';
import { createBookingService } from '../../src/services/bookingService.js';
import { createCheckinService } from '../../src/services/checkinService.js';
import { createEventService } from '../../src/services/eventService.js';
import { createSeatService } from '../../src/services/seatService.js';
import { createStaffService } from '../../src/services/staffService.js';
import { createWaitlistService } from '../../src/services/waitlistService.js';

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

export const REPOSITORIES = { memory: createMemoryRepository, sqlite: createSqliteRepository };

export function createManualClock(start) {
  let current = new Date(start);
  return {
    now: () => new Date(current),
    set(time) {
      current = new Date(time);
    },
    advance(ms) {
      current = new Date(current.getTime() + ms);
    },
  };
}

export const TICKET_SECRET = 'ticket-secret-ticket-secret';

export const EVENT_STARTS_AT = '2026-07-01T18:00:00.000Z';

export async function createWorld(makeRepository, { capacity = 10, priceCents = 500000 } = {}) {
  const clock = createManualClock('2026-06-01T12:00:00.000Z');
  const repository = makeRepository();
  const paymentGateway = createMockPaymentGateway();
  const seatService = createSeatService({ repository, clock });
  const bookingService = createBookingService({ repository, paymentGateway, clock, seatService });
  const waitlistService = createWaitlistService({ repository, bookingService, seatService, clock });
  const maintenance = createMaintenanceJob({ bookingService, waitlistService });
  const staffService = createStaffService({ repository, clock });
  const checkinService = createCheckinService({ repository, ticketSecret: TICKET_SECRET, clock });
  const eventService = createEventService({ repository });

  const event = await eventService.createEvent('org-1', { title: 'Lagos Tech Meetup', city: 'Lagos', startsAt: EVENT_STARTS_AT });
  const tier = await eventService.addTier('org-1', event.id, { name: 'General', priceCents, capacity });
  await eventService.publishEvent('org-1', event.id);

  return {
    clock,
    repository,
    paymentGateway,
    bookingService,
    waitlistService,
    staffService,
    checkinService,
    eventService,
    maintenance,
    event,
    tier,
    seatsSold: async () => (await repository.findTier(tier.id)).sold,
    book: (user, quantity = 1) => bookingService.book(user, { tierId: tier.id, quantity }),
    pay: (user, reference) => bookingService.pay(user, reference, { paymentToken: 'tok_success' }),
    join: (user, quantity = 1) => waitlistService.join(user, { tierId: tier.id, quantity }),
    // A staff account, assigned to the world's event unless told otherwise.
    async addStaff(name, { eventId = event.id } = {}) {
      const user = { id: name, name, email: `${name}@example.com`, role: 'staff', passwordHash: 'not-a-real-hash' };
      await repository.insertUser(user);
      if (eventId) await staffService.assign('org-1', eventId, { email: user.email });
      return user;
    },
    async paidTicket(user, quantity = 1) {
      const paid = await this.bookAndPay(user, quantity);
      const { token } = await checkinService.issueTicket(user, paid.reference);
      return { booking: paid, token };
    },
    async bookAndPay(user, quantity = 1) {
      const booking = await this.book(user, quantity);
      return this.pay(user, booking.reference);
    },
  };
}

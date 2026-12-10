// Booking rules for the API: book, pay (mock), cancel.
//
// Overselling (Build 5): in Build 4 we read the tier, checked for room, and then
// saved `sold + quantity`. With an `await` between the read and the save, fifty
// requests could all read "1 seat left" and all succeed. Now the repository
// checks and takes the seats in one atomic step (`reserveSeats`), and the
// number of rows it changed tells us whether we won the seat.

import { assertTransition } from '../domain/bookingStateMachine.js';
import { DomainError } from '../domain/errors.js';
import { newId, referenceCode } from '../domain/ids.js';
import { hasStarted, requireQuantity, requireText, soldOutError } from '../domain/validation.js';
import { calculateRefund } from '../domain/refundPolicy.js';
import { MINUTE } from '../lib/clock.js';
import { requireActor } from './eventService.js';
import { createSeatService } from './seatService.js';

function toPublicBooking(booking) {
  const { id, userId, chargeId, ...visible } = booking;
  return visible;
}

export function createBookingService({
  repository,
  paymentGateway,
  now = () => new Date(),
  seatService = createSeatService({ repository, now }),
  holdMinutes = 10,
}) {
  async function getOwnBooking(actorId, reference) {
    const booking = await repository.findBookingByReference(String(reference).toUpperCase());
    if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
    if (booking.userId !== actorId) {
      throw new DomainError('FORBIDDEN', 'Only the person who made this booking can do that');
    }
    return booking;
  }

  async function uniqueReference() {
    let reference;
    do {
      reference = referenceCode();
    } while (await repository.findBookingByReference(reference));
    return reference;
  }

  // A pending booking holds its seats only for a while.
  const isExpired = (booking) =>
    booking.status === 'pending' && new Date(booking.createdAt).getTime() + holdMinutes * MINUTE <= now().getTime();

  // Expire one booking. The compare-and-set means that if two things try to
  // expire it (the job and a late payer), only one gives the seats back.
  async function expireBooking(booking) {
    const won = await repository.transitionBooking(booking.reference, 'pending', {
      status: 'cancelled',
      cancelledAt: now().toISOString(),
    });
    if (won) await seatService.freeSeats(booking.tierId, booking.quantity);
    return won;
  }

  return {
    // Build 10: the waitlist already holds the seats, so this only writes the booking.
    async createBookingForHeldSeats(userId, tierId, quantity) {
      const tier = await repository.findTier(tierId);
      const booking = {
        id: newId(),
        reference: await uniqueReference(),
        userId,
        eventId: tier.eventId,
        tierId,
        quantity,
        amountCents: tier.priceCents * quantity,
        status: 'pending',
        createdAt: now().toISOString(),
      };
      return toPublicBooking(await repository.insertBooking(booking));
    },

    expireBooking,

    // For the maintenance job: every unpaid booking older than the hold time.
    async expireOldPendingBookings() {
      const cutoff = new Date(now().getTime() - holdMinutes * MINUTE).toISOString();
      let expired = 0;
      for (const booking of await repository.listPendingBookingsBefore(cutoff)) {
        if (await expireBooking(booking)) expired += 1;
      }
      return expired;
    },

    async book(actorId, input) {
      const userId = requireActor(actorId);
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new DomainError('VALIDATION', 'Request body must be a JSON object');
      }
      const { tierId, quantity } = input;
      requireText(tierId, 'tierId');
      requireQuantity(quantity);

      const tier = await repository.findTier(tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      const event = await repository.findEvent(tier.eventId);
      if (!event || event.status !== 'published') {
        throw new DomainError('INVALID_STATE', 'This event is not open for booking');
      }
      if (hasStarted(event, now())) throw new DomainError('EVENT_STARTED', 'This event has already started');

      // One atomic step decides who gets the seats. No check before it: a check
      // here would read a number that may already be out of date.
      if (!(await repository.reserveSeats(tierId, quantity))) {
        // Read again only to say how many seats are left in the message.
        throw soldOutError((await repository.findTier(tierId)) ?? tier);
      }

      const booking = {
        id: newId(),
        reference: await uniqueReference(),
        userId,
        eventId: event.id,
        tierId,
        quantity,
        amountCents: tier.priceCents * quantity,
        status: 'pending',
        createdAt: now().toISOString(),
      };
      try {
        return toPublicBooking(await repository.insertBooking(booking));
      } catch (error) {
        // The seats are ours but the booking was not saved: give them back.
        await seatService.freeSeats(tierId, quantity);
        throw error;
      }
    },

    // The caller's own bookings, newest first, each with enough about the event
    // and tier to show a ticket without another request.
    async listMine(actorId) {
      const bookings = await repository.listBookingsForUser(requireActor(actorId));
      return Promise.all(
        bookings.map(async (booking) => {
          const [event, tier] = await Promise.all([
            repository.findEvent(booking.eventId),
            repository.findTier(booking.tierId),
          ]);
          return {
            ...toPublicBooking(booking),
            event: event && { title: event.title, city: event.city, venue: event.venue, startsAt: event.startsAt },
            tierName: tier?.name,
          };
        }),
      );
    },

    async getBooking(actorId, reference) {
      return toPublicBooking(await getOwnBooking(requireActor(actorId), reference));
    },

    async pay(actorId, reference, input) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
      // Paying a paid or cancelled booking is refused before any money moves.
      assertTransition(booking.status, 'paid');
      // Too late: the hold ran out. Give the seats back now and say so.
      if (isExpired(booking)) {
        await expireBooking(booking);
        throw new DomainError('BOOKING_EXPIRED', 'This booking expired. Please book again.');
      }
      const paymentToken = requireText(input?.paymentToken, 'paymentToken');

      // The booking reference is the idempotency key: even if two pay requests
      // race past the check above, the gateway charges only once.
      const charge = await paymentGateway.charge({
        amountCents: booking.amountCents,
        paymentToken,
        idempotencyKey: booking.reference,
      });
      if (charge.status !== 'succeeded') {
        // The booking stays pending, so the attendee can try again.
        throw new DomainError('PAYMENT_DECLINED', 'The card was declined. Try another card.');
      }

      const paid = { ...booking, status: 'paid', chargeId: charge.chargeId, paidAt: now().toISOString() };
      return toPublicBooking(await repository.updateBooking(paid));
    },

    // What cancelling would do, shown BEFORE the person confirms.
    async previewCancel(actorId, reference) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
      assertTransition(booking.status, 'cancelled');
      if (booking.status === 'pending') {
        return { reference: booking.reference, status: 'pending', amountCents: 0, percent: 0, refundCents: 0 };
      }
      const event = await repository.findEvent(booking.eventId);
      const { percent, refundCents } = calculateRefund({
        amountCents: booking.amountCents,
        startsAt: event.startsAt,
        now: now(),
      });
      return { reference: booking.reference, status: booking.status, amountCents: booking.amountCents, percent, refundCents };
    },

    async cancel(actorId, reference) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
      // pending -> cancelled; paid -> refunded or cancelled. Anything else
      // (already cancelled, already refunded, checked in) is refused here.
      assertTransition(booking.status, 'cancelled');

      if (booking.status === 'pending') {
        const won = await repository.transitionBooking(booking.reference, 'pending', {
          status: 'cancelled',
          cancelledAt: now().toISOString(),
        });
        if (!won) throw new DomainError('INVALID_TRANSITION', 'This booking was already changed');
        await seatService.freeSeats(booking.tierId, booking.quantity);
        return toPublicBooking(await repository.findBookingByReference(booking.reference));
      }

      // A paid booking. Work out the refund first: an event that has started cannot be cancelled.
      const event = await repository.findEvent(booking.eventId);
      const { refundCents } = calculateRefund({ amountCents: booking.amountCents, startsAt: event.startsAt, now: now() });
      const finalStatus = refundCents > 0 ? 'refunded' : 'cancelled';

      // Step 1: claim the booking. Of two cancel requests at once, only ONE wins this.
      // The loser stops here, so the money and the seats are handled once.
      const won = await repository.transitionBooking(booking.reference, 'paid', {
        status: finalStatus,
        cancelledAt: now().toISOString(),
        refundCents,
      });
      if (!won) throw new DomainError('INVALID_TRANSITION', 'This booking was already changed');

      // Step 2: give the money back. If the provider fails, undo step 1, so the
      // attendee still has a valid paid ticket and can try again.
      if (refundCents > 0) {
        let refund;
        try {
          refund = await paymentGateway.refund({
            chargeId: booking.chargeId,
            amountCents: refundCents,
            idempotencyKey: booking.reference,
          });
        } catch {
          refund = { status: 'failed' };
        }
        if (refund.status !== 'succeeded') {
          await repository.transitionBooking(booking.reference, finalStatus, { status: 'paid' });
          throw new DomainError('REFUND_FAILED', 'The refund could not be made. Please try again.');
        }
      }

      // Step 3: only now give the seats back, and offer them to the waitlist.
      await seatService.freeSeats(booking.tierId, booking.quantity);
      return toPublicBooking(await repository.findBookingByReference(booking.reference));
    },
  };
}

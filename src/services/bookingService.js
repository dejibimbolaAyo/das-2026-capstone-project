// Booking rules for the API: book, pay (mock), cancel and refund, and expiry.
//
// Overselling (Build 5): in Build 4 we read the tier, checked for room, and then
// saved `sold + quantity`. With an `await` between the read and the save, fifty
// requests could all read "1 seat left" and all succeed. Now the repository
// checks and takes the seats in one atomic step (`reserveSeats`), and the
// number of rows it changed tells us whether we won the seat.
//
// Exactly-once changes (Build 8): a booking only changes status through
// `transitionBooking`, which succeeds for just one of any racing requests. The
// request that wins is the only one that gives the seats back.

import { HOLD_MINUTES } from '../config.js';
import { assertTransition } from '../domain/bookingStateMachine.js';
import { DomainError } from '../domain/errors.js';
import { newId, referenceCode } from '../domain/ids.js';
import { calculateRefund } from '../domain/refundPolicy.js';
import { requireQuantity, requireText, soldOutError } from '../domain/validation.js';
import { systemClock } from '../lib/clock.js';
import { requireActor, resolvePage } from './eventService.js';
import { createSeatService } from './seatService.js';

const MINUTE_MS = 60_000;

export function createBookingService({
  repository,
  paymentGateway,
  clock = systemClock,
  holdMinutes = HOLD_MINUTES,
  seatService = createSeatService({ repository, clock }),
}) {
  const holdMs = holdMinutes * MINUTE_MS;

  const holdDeadline = (booking) => new Date(Date.parse(booking.createdAt) + holdMs);

  function toPublicBooking(booking) {
    const { id, userId, chargeId, ...visible } = booking;
    return booking.status === 'pending' ? { ...visible, holdExpiresAt: holdDeadline(booking).toISOString() } : visible;
  }

  const isHoldOver = (booking) =>
    booking.expiredAt !== undefined || (booking.status === 'pending' && clock.now() >= holdDeadline(booking));

  function withEventAndTier(bookings) {
    return Promise.all(
      bookings.map(async (booking) => {
        const [event, tier] = await Promise.all([repository.findEvent(booking.eventId), repository.findTier(booking.tierId)]);
        return {
          ...toPublicBooking(booking),
          event: event && { title: event.title, city: event.city, venue: event.venue, startsAt: event.startsAt },
          tierName: tier?.name,
        };
      }),
    );
  }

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

  // The seats are already taken (reserved by this request or held by a waitlist
  // offer). This only records the booking.
  async function insertPendingBooking({ userId, event, tier, quantity }) {
    return repository.insertBooking({
      id: newId(),
      reference: await uniqueReference(),
      userId,
      eventId: event.id,
      tierId: tier.id,
      quantity,
      amountCents: tier.priceCents * quantity,
      status: 'pending',
      createdAt: clock.now().toISOString(),
    });
  }

  async function cancelPending(booking) {
    const cancelled = await repository.transitionBooking('pending', {
      ...booking,
      status: 'cancelled',
      cancelledAt: clock.now().toISOString(),
    });
    if (!cancelled) throw changedElsewhere();
    await seatService.release(booking.tierId, booking.quantity);
    return cancelled;
  }

  async function cancelPaid(booking) {
    const event = await repository.findEvent(booking.eventId);
    const { refundCents } = calculateRefund({
      amountCents: booking.amountCents,
      startsAt: event.startsAt,
      now: clock.now(),
    });

    // Claim the booking first. Only one of two racing cancels gets past here.
    const status = refundCents > 0 ? 'refunded' : 'cancelled';
    const claimed = await repository.transitionBooking('paid', {
      ...booking,
      status,
      refundCents,
      cancelledAt: clock.now().toISOString(),
    });
    if (!claimed) throw changedElsewhere();

    if (refundCents > 0) {
      try {
        await paymentGateway.refund({
          chargeId: booking.chargeId,
          amountCents: refundCents,
          idempotencyKey: booking.reference,
        });
      } catch (error) {
        // No money went back, so the booking is still paid and can be cancelled again.
        await repository.transitionBooking(status, booking);
        throw error;
      }
    }
    await seatService.release(booking.tierId, booking.quantity);
    return claimed;
  }

  return {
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

      // One atomic step decides who gets the seats. No check before it: a check
      // here would read a number that may already be out of date.
      if (!(await repository.reserveSeats(tierId, quantity))) {
        // Read again only to say how many seats are left in the message.
        throw soldOutError((await repository.findTier(tierId)) ?? tier);
      }

      try {
        return toPublicBooking(await insertPendingBooking({ userId, event, tier, quantity }));
      } catch (error) {
        // The seats are ours but the booking was not saved: give them back.
        await seatService.release(tierId, quantity);
        throw error;
      }
    },

    // For a waitlist offer that was accepted: the seats are already held, so
    // this records the booking without reserving them again.
    async bookHeldSeats(userId, tierId, quantity) {
      const tier = await repository.findTier(tierId);
      const event = await repository.findEvent(tier.eventId);
      return toPublicBooking(await insertPendingBooking({ userId, event, tier, quantity }));
    },

    // The caller's own bookings, newest first, each with enough about the event
    // and tier to show a ticket without another request.
    async listMine(actorId) {
      return withEventAndTier(await repository.listBookingsForUser(requireActor(actorId)));
    },

    // The same list, one page at a time. total is every booking the caller has.
    async listMinePage(actorId, paging) {
      const userId = requireActor(actorId);
      const page = resolvePage(paging);
      const [bookings, total] = await Promise.all([
        repository.listBookingsForUserPage(userId, page),
        repository.countBookingsForUser(userId),
      ]);
      return { bookings: await withEventAndTier(bookings), total, ...page };
    },

    async getBooking(actorId, reference) {
      return toPublicBooking(await getOwnBooking(requireActor(actorId), reference));
    },

    async pay(actorId, reference, input) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
      if (isHoldOver(booking)) {
        throw new DomainError('BOOKING_EXPIRED', 'The time to pay for this booking has run out. Book again.');
      }
      // Paying a paid or cancelled booking is refused before any money moves.
      assertTransition(booking.status, 'paid');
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

      const paid = await repository.transitionBooking('pending', {
        ...booking,
        status: 'paid',
        chargeId: charge.chargeId,
        paidAt: clock.now().toISOString(),
      });
      if (!paid) {
        // Cancelled or expired while the card was being charged: the seats are
        // already free, so the money must go back.
        await paymentGateway.refund({
          chargeId: charge.chargeId,
          amountCents: booking.amountCents,
          idempotencyKey: booking.reference,
        });
        throw new DomainError(
          'INVALID_TRANSITION',
          'The booking was cancelled while the payment was being made. The card was refunded.',
        );
      }
      return toPublicBooking(paid);
    },

    // What cancelling would refund right now, so the attendee can see it before
    // they confirm. An unpaid booking has nothing to refund.
    async previewRefund(actorId, reference) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
      assertTransition(booking.status, 'cancelled');
      if (booking.status === 'pending') return { percent: 0, refundCents: 0 };

      const event = await repository.findEvent(booking.eventId);
      return calculateRefund({ amountCents: booking.amountCents, startsAt: event.startsAt, now: clock.now() });
    },

    async cancel(actorId, reference) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
      assertTransition(booking.status, 'cancelled');
      const cancelled = booking.status === 'paid' ? await cancelPaid(booking) : await cancelPending(booking);
      return toPublicBooking(cancelled);
    },

    // Cancels unpaid bookings whose hold has run out and gives their seats back.
    async expireUnpaidBookings() {
      const cutoff = new Date(clock.now().getTime() - holdMs).toISOString();
      let expired = 0;
      for (const booking of await repository.listPendingBookingsCreatedAtOrBefore(cutoff)) {
        const at = clock.now().toISOString();
        const cancelled = await repository.transitionBooking('pending', {
          ...booking,
          status: 'cancelled',
          cancelledAt: at,
          expiredAt: at,
        });
        // It was paid or cancelled since we listed it: leave it alone.
        if (!cancelled) continue;
        await seatService.release(booking.tierId, booking.quantity);
        expired += 1;
      }
      return expired;
    },
  };
}

function changedElsewhere() {
  return new DomainError('INVALID_TRANSITION', 'The booking was changed by another request. Check its status and try again.');
}

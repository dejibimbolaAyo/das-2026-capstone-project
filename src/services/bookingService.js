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
import { requireQuantity, requireText, soldOutError } from '../domain/validation.js';
import { calculateRefund } from '../domain/refundPolicy.js';
import { requireActor } from './eventService.js';
import { offerNextWaitlistSeat } from './seatService.js';
import { signTicket } from '../lib/ticketToken.js';

export const HOLD_MS = 10 * 60 * 1000;

function toPublicBooking(booking) {
  const { id, userId, chargeId, ...visible } = booking;
  if (visible.status === 'pending' && visible.createdAt) {
    visible.holdUntil = new Date(new Date(visible.createdAt).getTime() + HOLD_MS).toISOString();
  }
  return visible;
}

export function createBookingService({ repository, paymentGateway, now = () => new Date(), ticketSecret }) {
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
        await repository.releaseSeats(tierId, quantity);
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
          const visible = toPublicBooking(booking);
          if (ticketSecret && (booking.status === 'paid' || booking.status === 'checked_in')) {
            const issuedAt = Number.isNaN(new Date(booking.paidAt).getTime()) ? Date.now() : new Date(booking.paidAt).getTime();
            visible.ticketCode = signTicket({ bookingReference: booking.reference, issuedAt }, ticketSecret);
          }
          return {
            ...visible,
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
      const nowValue = now instanceof Date ? now : now();
      const currentTime = nowValue instanceof Date ? nowValue : new Date(nowValue);
      if (booking.status === 'pending') {
        const holdUntil = new Date(new Date(booking.createdAt).getTime() + HOLD_MS);
        if (currentTime >= holdUntil) {
          const transitioned = await repository.transitionBooking?.(booking.reference, 'pending', {
            status: 'cancelled', cancelledAt: currentTime.toISOString(),
          });
          if (transitioned !== false) {
            await repository.releaseSeats(booking.tierId, booking.quantity);
            await offerNextWaitlistSeat({ repository, tierId: booking.tierId, quantity: booking.quantity, now: currentTime });
          }
          throw new DomainError('BOOKING_EXPIRED', 'The booking hold has expired');
        }
      }
      if (booking.status === 'cancelled') {
        const holdUntil = new Date(new Date(booking.createdAt).getTime() + HOLD_MS);
        const cancelledTime = booking.cancelledAt ? new Date(booking.cancelledAt) : null;
        if (holdUntil <= currentTime || (cancelledTime && holdUntil <= cancelledTime)) {
          throw new DomainError('BOOKING_EXPIRED', 'The booking hold has expired');
        }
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

      const paid = { ...booking, status: 'paid', chargeId: charge.chargeId, paidAt: currentTime.toISOString() };
      const saved = toPublicBooking(await repository.updateBooking(paid));
      if (ticketSecret) saved.ticketCode = signTicket({ bookingReference: booking.reference, issuedAt: currentTime.getTime() }, ticketSecret);
      return saved;
    },

    async previewCancel(actorId, reference) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
      assertTransition(booking.status, 'cancelled');
      if (booking.status === 'pending') return { refundCents: 0, refundAmountCents: 0, status: booking.status };

      const event = await repository.findEvent(booking.eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
      const nowValue = now instanceof Date ? now : now();
      const refundCents = calculateRefund({
        amountCents: booking.amountCents,
        startsAt: event.startsAt,
        now: nowValue,
      });
      return { refundCents, refundAmountCents: refundCents, status: booking.status };
    },

    async cancel(actorId, reference) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
      assertTransition(booking.status, 'cancelled');
      const nowValue = now instanceof Date ? now : now();
      const currentTime = nowValue instanceof Date ? nowValue : new Date(nowValue);

      if (booking.status === 'pending') {
        const transitioned = await repository.transitionBooking?.(booking.reference, 'pending', {
          status: 'cancelled', cancelledAt: currentTime.toISOString(),
        });
        if (transitioned === false) throw new DomainError('INVALID_TRANSITION', 'The booking has already changed');
        await repository.releaseSeats(booking.tierId, booking.quantity);
        await offerNextWaitlistSeat({ repository, tierId: booking.tierId, quantity: booking.quantity, now: currentTime });
        return toPublicBooking({ ...booking, status: 'cancelled', cancelledAt: currentTime.toISOString() });
      }

      const event = await repository.findEvent(booking.eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
      const refundCents = calculateRefund({
        amountCents: booking.amountCents,
        startsAt: event.startsAt,
        now: currentTime,
      });

      if (refundCents > 0) {
        await paymentGateway.refund?.({
          amountCents: refundCents,
          idempotencyKey: `refund:${booking.reference}`,
          paymentId: booking.chargeId,
        });
      }

      const refunded = {
        ...booking,
        status: 'refunded',
        cancelledAt: currentTime.toISOString(),
        refundCents,
      };
      const transitioned = await repository.transitionBooking?.(booking.reference, 'paid', refunded);
      if (transitioned === false) throw new DomainError('INVALID_TRANSITION', 'The booking has already changed');
      await repository.releaseSeats(booking.tierId, booking.quantity);
      await offerNextWaitlistSeat({ repository, tierId: booking.tierId, quantity: booking.quantity, now: currentTime });
      return toPublicBooking(refunded);
    },
  };
}

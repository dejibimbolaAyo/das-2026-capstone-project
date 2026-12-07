
import { assertTransition } from '../domain/bookingStateMachine.js';
import { DomainError } from '../domain/errors.js';
import { newId, referenceCode } from '../domain/ids.js';
import { requireQuantity, requireText, soldOutError } from '../domain/validation.js';
import { calculateRefund } from '../domain/refundPolicy.js';
import { requireActor } from './eventService.js';

function toPublicBooking(booking) {
  const { id, userId, chargeId, ...visible } = booking;
  return visible;
}

export function createBookingService({ repository, paymentGateway, waitlistService, now = () => new Date(), holdMs = 10 * 60 * 1000 }) {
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

      if (!(await repository.reserveSeats(tierId, quantity))) {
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
        holdUntil: new Date(now().getTime() + holdMs).toISOString(),
      };

      try {
        return toPublicBooking(await repository.insertBooking(booking));
      } catch (error) {
        await repository.releaseSeats(tierId, quantity);
        throw error;
      }
    },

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
            event: event && {
              title: event.title,
              city: event.city,
              venue: event.venue,
              startsAt: event.startsAt,
            },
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
      const currentTime = now();
      const holdExpired = booking.holdUntil && currentTime.getTime() >= new Date(booking.holdUntil).getTime();
      const expiredCancellation = booking.status === 'cancelled' && holdExpired &&
        booking.cancelledAt && new Date(booking.cancelledAt).getTime() >= new Date(booking.holdUntil).getTime();
      if (expiredCancellation) {
        throw new DomainError('BOOKING_EXPIRED', 'This booking hold has expired. Please book again.');
      }
      if (booking.status === 'pending' && holdExpired) {
        const expired = { ...booking, status: 'cancelled', cancelledAt: currentTime.toISOString() };
        const updated = await repository.updateBooking(expired, 'pending');
        if (updated) {
          await repository.releaseSeats(booking.tierId, booking.quantity);
          await waitlistService?.offerNext(booking.tierId);
        }
        throw new DomainError('BOOKING_EXPIRED', 'This booking hold has expired. Please book again.');
      }
      assertTransition(booking.status, 'paid');

      const paymentToken = requireText(input?.paymentToken, 'paymentToken');

      const charge = await paymentGateway.charge({
        amountCents: booking.amountCents,
        paymentToken,
        idempotencyKey: booking.reference,
      });

      if (charge.status !== 'succeeded') {
        throw new DomainError('PAYMENT_DECLINED', 'The card was declined. Try another card.');
      }

      const paid = {
        ...booking,
        status: 'paid',
        chargeId: charge.chargeId,
        paidAt: now().toISOString(),
        holdUntil: null,
      };

      const updated = await repository.updateBooking(paid, 'pending');

if (!updated) {
  throw new DomainError('INVALID_STATE', 'This booking is no longer pending');
}

return toPublicBooking(updated);
},
async cancel(actorId, reference) {
      const booking = await getOwnBooking(requireActor(actorId), reference);

      if (booking.status === 'pending') {
  assertTransition('pending', 'cancelled');

  const cancelled = {
  ...booking,
  status: 'cancelled',
  cancelledAt: now().toISOString(),
};

const updated = await repository.updateBooking(cancelled, 'pending');

if (!updated) {
  throw new DomainError('INVALID_STATE', 'This booking is no longer pending');
}

await repository.releaseSeats(booking.tierId, booking.quantity);
await waitlistService?.offerNext(booking.tierId);

return toPublicBooking(updated);
}

if (booking.status !== 'paid') {
        throw new DomainError('INVALID_STATE', 'This booking cannot be cancelled');
      }

      const event = await repository.findEvent(booking.eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found');

      const refund = calculateRefund({
        amountCents: booking.amountCents,
        eventStartsAt: event.startsAt,
        now: now(),
      });

      const paymentRefund = await paymentGateway.refund({
        chargeId: booking.chargeId,
        amountCents: refund.refundCents,
        idempotencyKey: `refund-${booking.reference}`,
      });

      if (paymentRefund.status !== 'succeeded') {
        throw new DomainError('REFUND_FAILED', 'The refund could not be processed');
      }

      assertTransition('paid', 'refunded');

      const refunded = {
  ...booking,
  status: 'refunded',
  cancelledAt: now().toISOString(),
};

const updated = await repository.updateBooking(refunded, 'paid');

if (!updated) {
  throw new DomainError('INVALID_STATE', 'This booking has already been cancelled or refunded');
}

await repository.releaseSeats(booking.tierId, booking.quantity);
      await waitlistService?.offerNext(booking.tierId);

      return {
        ...toPublicBooking(updated),
        refundCents: refund.refundCents,
        refundPercentage: refund.percentage,
      };
    },
  };
}

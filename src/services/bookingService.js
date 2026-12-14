import { assertTransition } from '../domain/bookingStateMachine.js';
import { DomainError } from '../domain/errors.js';
import { newId, referenceCode } from '../domain/ids.js';
import { requireQuantity, requireText, soldOutError } from '../domain/validation.js';
import { requireActor } from './eventService.js';
import { calculateRefund } from '../domain/refundPolicy.js';
import { signTicketToken } from '../lib/ticketToken.js';

function toPublicBooking(booking, ticketSecret) {
  const { id, userId, chargeId, ...visible } = booking;

  if (booking.status === 'paid' && ticketSecret) {
    visible.ticketToken = signTicketToken(
      booking.reference,
      ticketSecret,
      { now: () => new Date(booking.paidAt).getTime() },
    );
  }

  return visible;
}

export function createBookingService({
  repository,
  paymentGateway,
  ticketSecret,
  now = () => new Date(),
  onSeatsReleased = async () => {},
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
      };
      try {
        return toPublicBooking(await repository.insertBooking(booking), ticketSecret);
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
            ...toPublicBooking(booking, ticketSecret),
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
      return toPublicBooking(
        await getOwnBooking(requireActor(actorId), reference),
        ticketSecret,
      );
    },

    async pay(actorId, reference, input) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
      if (booking.status === 'expired') {
        throw new DomainError(
          'BOOKING_EXPIRED',
          'This booking has expired and can no longer be paid',
        );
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

      const paidAt = now().toISOString();
      const paid = {
        ...booking,
        status: 'paid',
        chargeId: charge.chargeId,
        paidAt,
      };

      return toPublicBooking(
        await repository.updateBooking(paid),
        ticketSecret,
      );
    },

    async cancel(actorId, reference) {
      const booking = await getOwnBooking(requireActor(actorId), reference);

      if (booking.status === 'pending') {
        assertTransition(booking.status, 'cancelled');

        const cancelled = {
          ...booking,
          status: 'cancelled',
          cancelledAt: now().toISOString(),
        };

        const result = await repository.transitionBookingAndReleaseSeats(
          cancelled,
          'pending',
        );

        if (!result) {
          throw new DomainError(
            'INVALID_TRANSITION',
            'This booking has already been changed',
          );
        }

        await onSeatsReleased(booking.tierId);
        return toPublicBooking(result, ticketSecret);
      }

      assertTransition(booking.status, 'refunded');

      const event = await repository.findEvent(booking.eventId);
      if (!event) {
        throw new DomainError('NOT_FOUND', 'Event not found');
      }

      const cancellationTime = now();
      const refund = calculateRefund({
        amountCents: booking.amountCents,
        startsAt: event.startsAt,
        now: cancellationTime,
      });

      const gatewayRefund = await paymentGateway.refund({
        chargeId: booking.chargeId,
        amountCents: refund.refundCents,
        idempotencyKey: `refund:${booking.reference}`,
      });

      if (gatewayRefund.status !== 'succeeded') {
        throw new DomainError(
          'REFUND_FAILED',
          gatewayRefund.reason || 'The refund could not be processed',
        );
      }

      const refunded = {
        ...booking,
        status: 'refunded',
        refundCents: refund.refundCents,
        refundId: gatewayRefund.refundId,
        refundedAt: cancellationTime.toISOString(),
        cancelledAt: cancellationTime.toISOString(),
      };

      const result = await repository.transitionBookingAndReleaseSeats(
        refunded,
        'paid',
      );

      if (!result) {
        throw new DomainError(
          'INVALID_TRANSITION',
          'This booking has already been changed',
        );
      }

      await onSeatsReleased(booking.tierId);
      return toPublicBooking(result, ticketSecret);
    },
  };
}

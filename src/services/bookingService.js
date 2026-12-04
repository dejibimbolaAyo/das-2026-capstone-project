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

export const BOOKING_HOLD_DURATION_MS = 10 * 60 * 1000;

function toPublicBooking(booking) {
  const { id, userId, chargeId, ...visible } = booking;
  return visible;
}

export function createBookingService({ repository, paymentGateway, now = () => new Date(), onSeatsFreed }) {

  async function expireIfDue(booking) {
    if (booking.status !== 'pending') {
      return booking;
    }

    const expiresAt =
      new Date(booking.createdAt).getTime() + BOOKING_HOLD_DURATION_MS;

    if (now().getTime() < expiresAt) {
      return booking;
    }

    const expired = {
      ...booking,
      status: 'expired',
      cancelledAt: now().toISOString(),
    };

    const result = await repository.transitionBookingAndReleaseSeats(
      expired,
      'pending',
    );

    if (result) {
      await onSeatsFreed?.(booking.tierId);
      return result;
    }

    // Another request may have paid, cancelled, or expired this booking.
    return (
      (await repository.findBookingByReference(booking.reference)) ?? booking
    );
  }

  async function getOwnBooking(actorId, reference) {
    const booking = await repository.findBookingByReference(String(reference).toUpperCase());

    if (!booking) {
      throw new DomainError('NOT_FOUND', 'Booking not found');
    }

    if (booking.userId !== actorId) {
      throw new DomainError('FORBIDDEN', 'Only the person who made this booking can do that');
    }

    return expireIfDue(booking);
  }

  async function uniqueReference() {
    let reference;

    do {
      reference = referenceCode();
    } while (await repository.findBookingByReference(reference));

    return reference;
  }

  async function transitionAndRelease(booking, expectedStatus) {
    const result = await repository.transitionBookingAndReleaseSeats(
      booking,
      expectedStatus,
    );

    if (!result) {
      const latest = await repository.findBookingByReference(booking.reference);

      if (latest) {
        assertTransition(latest.status, booking.status);
      }

      throw new DomainError('INVALID_STATE', 'The booking could not be updated');
    }

    await onSeatsFreed?.(booking.tierId);
    return toPublicBooking(result);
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

      if (!tier) {
        throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      }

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
        return toPublicBooking(await repository.insertBooking(booking));
      } catch (error) {
        await repository.releaseSeats(tierId, quantity);
        throw error;
      }
    },

    async listMine(actorId) {
      const bookings = await repository.listBookingsForUser(requireActor(actorId));
      const currentBookings = await Promise.all(
        bookings.map((booking) => expireIfDue(booking)),
  );

    return Promise.all(
    currentBookings.map(async (booking) => {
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

      if (booking.status === 'expired') {
        throw new DomainError(
          'BOOKING_EXPIRED',
          'This booking has expired. Please make a new booking.',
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
        throw new DomainError(
          'PAYMENT_DECLINED',
          'The card was declined. Try another card.',
        );
      }

      const paid = {
        ...booking,
        status: 'paid',
        chargeId: charge.chargeId,
        paidAt: now().toISOString(),
      };

      const result = await repository.transitionBooking(paid, 'pending');

      if (result) {
        return toPublicBooking(result);
      }

      // Another request may have completed payment or expired the booking.
      const latest = await repository.findBookingByReference(booking.reference);

      // Concurrent payment requests share the same idempotent charge.
      if (latest?.status === 'paid') {
        return toPublicBooking(latest);
      }

      // If expiry or cancellation won the race, reverse the charge.
      if (latest?.status === 'expired' || latest?.status === 'cancelled') {
        const refund = await paymentGateway.refund({
          chargeId: charge.chargeId,
          amountCents: booking.amountCents,
          idempotencyKey: `late-payment:${booking.reference}`,
        });

        if (refund.status !== 'succeeded') {
          throw new DomainError(
            'REFUND_FAILED',
            'Payment succeeded but could not be reversed.',
          );
        }

        if (latest.status === 'expired') {
          throw new DomainError(
            'BOOKING_EXPIRED',
            'This booking has expired. Please make a new booking.',
          );
        }
      }

      throw new DomainError(
        'INVALID_STATE',
        'The booking could not be updated.',
      );
    },

    async cancel(actorId, reference) {
      const booking = await getOwnBooking(requireActor(actorId), reference);

      if (booking.status === 'pending') {
        assertTransition(booking.status, 'cancelled');

        return transitionAndRelease(
          {
            ...booking,
            status: 'cancelled',
            cancelledAt: now().toISOString(),
          },
          'pending',
        );
      }

      if (booking.status !== 'paid') {
        assertTransition(booking.status, 'cancelled');
      }

      const event = await repository.findEvent(booking.eventId);

      if (!event) {
        throw new DomainError('NOT_FOUND', 'Event not found');
      }

      const currentTime = now();

      const refundAmountCents = calculateRefund({
        amountCents: booking.amountCents,
        startsAt: event.startsAt,
        now: currentTime,
      });

      const nextStatus = refundAmountCents > 0 ? 'refunded' : 'cancelled';

      assertTransition(booking.status, nextStatus);

      if (refundAmountCents > 0) {
        if (!booking.chargeId) {
          throw new DomainError('REFUND_FAILED', 'The original payment charge could not be found');
        }

        const refund = await paymentGateway.refund({
          chargeId: booking.chargeId,
          amountCents: refundAmountCents,
          idempotencyKey: `refund:${booking.reference}`,
        });

        if (refund.status !== 'succeeded') {
          throw new DomainError('REFUND_FAILED', 'The refund could not be completed');
        }
      }

      const cancelled = {
        ...booking,
        status: nextStatus,
        cancelledAt: currentTime.toISOString(),
        refundAmountCents,
      };

      return transitionAndRelease(cancelled, 'paid');
    },
  };
}

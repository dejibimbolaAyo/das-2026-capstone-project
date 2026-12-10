
import {
  createStore,
  bookTickets as bookDomainTickets,
} from '../domain/inventory.js';

import { assertTransition } from '../domain/bookingStateMachine.js';
import { DomainError } from '../domain/errors.js';
import { calculateRefund } from '../domain/refundPolicy.js';
import { systemClock } from '../lib/clock.js';
import { BOOKING_HOLD_MS } from '../config.js';
import { offerNextOnWaitlist } from './waitlistService.js';

// Create a booking
export async function createBooking(
  repository,
  tierId,
  userId,
  quantity,
  clock = systemClock
) {
  const tier = await repository.getTierById(tierId);

  if (!tier) {
    throw new DomainError('NOT_FOUND', 'Ticket tier not found');
  }

  const event = await repository.getEventById(tier.eventId);

  if (!event || event.status !== 'published') {
    throw new DomainError(
      'INVALID_STATE',
      'Tickets can only be booked for published events'
    );
  }

  const store = createStore();
  store.tiers.set(tier.id, tier);

  const booking = bookDomainTickets(store, tierId, userId, quantity);

  const createdAt = clock.now();

  // Keep the event ID so cancellation can find the event date.
  booking.eventId = event.id;
  booking.createdAt = createdAt.toISOString();
  booking.expiresAt = new Date(
    createdAt.getTime() + BOOKING_HOLD_MS
  ).toISOString();

  if (repository.createBookingAtomically) {
    return repository.createBookingAtomically(
      tierId,
      userId,
      quantity,
      booking
    );
  }

  await repository.updateTier(tierId, tier);
  await repository.createBooking(booking);

  return booking;
}

// Check whether a pending booking has reached its expiry time.
function hasBookingExpired(booking, now) {
  if (booking.expiredAt) {
    return true;
  }

  let expiresAt;

  if (booking.expiresAt) {
    expiresAt = new Date(booking.expiresAt).getTime();
  } else {
    const createdAt = new Date(booking.createdAt).getTime();

    if (!Number.isFinite(createdAt)) {
      return false;
    }

    expiresAt = createdAt + BOOKING_HOLD_MS;
  }

  return Number.isFinite(expiresAt) && expiresAt <= now.getTime();
}

// Pay for a booking
export async function payBooking(
  repository,
  reference,
  userId,
  paymentGateway,
  { decline = false } = {},
  clock = systemClock
) {
  const booking = await repository.getBookingByReference(reference);

  if (!booking || booking.userId !== userId) {
    throw new DomainError('NOT_FOUND', 'Booking not found');
  }

  // A booking already marked as expired must never be charged.
  if (booking.expiredAt) {
    throw new DomainError(
      'BOOKING_EXPIRED',
      'This booking has expired. Please make a new booking.'
    );
  }

  // Expire an overdue pending booking immediately if maintenance
  // has not processed it yet.
  if (
    booking.status === 'pending' &&
    hasBookingExpired(booking, clock.now())
  ) {
    const expiredAt = clock.now().toISOString();

    try {
      const expiredBooking = await repository.cancelBookingAtomically(
        reference,
        { expiredAt }
      );

      if (expiredBooking) {
        await offerNextOnWaitlist(
          repository,
          expiredBooking.tierId,
          clock
        );
      }
    } catch (error) {
      if (
        !['BOOKING_NOT_CANCELLABLE', 'BOOKING_NOT_FOUND'].includes(
          error.message
        )
      ) {
        throw error;
      }

      // Another operation may have changed the booking while this
      // request was running. Check its latest state.
      const latestBooking = await repository.getBookingByReference(
        reference
      );

      if (latestBooking?.expiredAt) {
        throw new DomainError(
          'BOOKING_EXPIRED',
          'This booking has expired. Please make a new booking.'
        );
      }

      if (!latestBooking) {
        throw new DomainError('NOT_FOUND', 'Booking not found');
      }

      assertTransition(latestBooking.status, 'paid');
    }

    throw new DomainError(
      'BOOKING_EXPIRED',
      'This booking has expired. Please make a new booking.'
    );
  }

  assertTransition(booking.status, 'paid');

  const payment = await paymentGateway.charge({ decline });

  if (payment.status === 'declined') {
    throw new DomainError('PAYMENT_DECLINED', 'Your payment was declined');
  }

  return repository.updateBooking(reference, {
    ...booking,
    status: 'paid',
    paymentReference: payment.transactionReference,
  });
}

// Cancel a pending or paid booking
export async function cancelBooking(
  repository,
  reference,
  userId,
  paymentGateway,
  clock = systemClock
) {
  const booking = await repository.getBookingByReference(reference);

  if (!booking || booking.userId !== userId) {
    throw new DomainError('NOT_FOUND', 'Booking not found');
  }

  if (!['pending', 'paid'].includes(booking.status)) {
    throw new DomainError(
      'INVALID_STATE',
      `A ${booking.status} booking cannot be cancelled`
    );
  }

  assertTransition(
    booking.status,
    booking.status === 'paid' ? 'refunded' : 'cancelled'
  );

  let refundDetails = {};

  if (booking.status === 'paid') {
    const event = await repository.getEventById(booking.eventId);

    if (!event) {
      throw new DomainError('NOT_FOUND', 'Event not found');
    }

    const refund = calculateRefund({
      amountCents: booking.amountCents,
      startsAt: event.startsAt,
      now: clock.now(),
    });

    const result = await paymentGateway.refund({
      amountCents: refund.refundCents,
    });

    if (result.status !== 'succeeded') {
      throw new DomainError(
        'REFUND_FAILED',
        'The refund could not be processed'
      );
    }

    refundDetails = {
      refundCents: refund.refundCents,
      refundReference: result.refundReference,
    };
  }

  try {
    if (repository.cancelBookingAtomically) {
      const cancelledBooking = await repository.cancelBookingAtomically(
        reference,
        refundDetails
      );

      await offerNextOnWaitlist(
        repository,
        cancelledBooking.tierId,
        clock
      );

      return cancelledBooking;
    }

    throw new Error('Repository does not support atomic cancellation');
  } catch (error) {
    if (error.message === 'BOOKING_NOT_FOUND') {
      throw new DomainError('NOT_FOUND', 'Booking not found');
    }

    if (error.message === 'BOOKING_NOT_CANCELLABLE') {
      throw new DomainError(
        'INVALID_STATE',
        'This booking cannot be cancelled'
      );
    }

    throw error;
  }
}

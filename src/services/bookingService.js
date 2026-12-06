// Build 4 + Build 5: the booking use cases.
// Uses atomic reserveSeats / releaseSeats to prevent overselling.

import { newId, referenceCode } from '../domain/ids.js';
import { DomainError } from '../domain/errors.js';
import { requireText, requireQuantity } from '../domain/validation.js';
import { MAX_TICKETS_PER_BOOKING } from '../domain/inventory.js';
import { assertTransition } from '../domain/bookingStateMachine.js';

export function createBookingService({ repo, payments }) {
  async function loadOwnBooking(userId, rawReference) {
    const reference = requireText(rawReference, 'reference').toUpperCase();
    const booking = await repo.getBookingByReference(reference);
    if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
    if (booking.userId !== userId) {
      throw new DomainError('FORBIDDEN', 'This booking belongs to someone else');
    }
    return booking;
  }

  async function book(userId, input) {
    const tierId = requireText(input.tierId, 'tierId');
    const quantity = requireQuantity(input.quantity, MAX_TICKETS_PER_BOOKING);

    const tier = await repo.getTier(tierId);
    if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
    const event = await repo.getEvent(tier.eventId);
    if (event.status !== 'published') {
      throw new DomainError('INVALID_STATE', 'This event is not open for booking');
    }

    const reserved = await repo.reserveSeats(tierId, quantity);
    if (!reserved) {
      const latest = await repo.getTier(tierId);
      const left = latest.capacity - latest.sold;
      const message = left === 0 ? `${latest.name} is sold out` : `Only ${left} ticket(s) left in ${latest.name}`;
      throw new DomainError('SOLD_OUT', message);
    }

    try {
      let reference;
      do {
        reference = referenceCode();
      } while (await repo.getBookingByReference(reference));

      return await repo.insertBooking({
        id: newId(),
        reference,
        userId,
        tierId,
        quantity,
        amountCents: tier.priceCents * quantity,
        status: 'pending',
        createdAt: new Date().toISOString(),
      });
    } catch (error) {
      await repo.releaseSeats(tierId, quantity);
      throw error;
    }
  }

  async function getBooking(userId, reference) {
    return loadOwnBooking(userId, reference);
  }
  async function listMyBookings(userId) {
      return repo.listBookingsByUser(userId);
    }

  async function pay(userId, reference, input) {
    const booking = await loadOwnBooking(userId, reference);
    assertTransition(booking.status, 'paid');

    const result = await payments.charge({
      amountCents: booking.amountCents,
      reference: booking.reference,
      token: input.paymentToken,
    });
    if (!result.approved) {
      throw new DomainError('PAYMENT_DECLINED', 'The card was declined');
    }
    return repo.updateBooking(booking.reference, { status: 'paid', paidAt: new Date().toISOString() });
  }

  async function cancel(userId, reference) {
    const booking = await loadOwnBooking(userId, reference);
    if (booking.status === 'paid') {
      throw new DomainError('INVALID_STATE', 'A paid booking cannot be cancelled yet; refunds arrive later');
    }
    assertTransition(booking.status, 'cancelled');

    await repo.releaseSeats(booking.tierId, booking.quantity);
    return repo.updateBooking(booking.reference, { status: 'cancelled' });
  }

  return { book, getBooking, listMyBookings, pay, cancel };
}


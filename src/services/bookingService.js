// Build 4: the booking use cases.
// The life-cycle rules come from src/domain/bookingStateMachine.js. We do not
// copy them here: we ask the state machine.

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

    // KNOWN GAP (fixed in Build 5): this reads the seats, checks them, then writes.
    // Two requests at the same moment can both read the same number.
    const left = tier.capacity - tier.sold;
    if (left < quantity) {
      const message = left === 0 ? `${tier.name} is sold out` : `Only ${left} ticket(s) left in ${tier.name}`;
      throw new DomainError('SOLD_OUT', message);
    }
    await repo.updateTier(tierId, { sold: tier.sold + quantity });

    let reference;
    do {
      reference = referenceCode();
    } while (await repo.getBookingByReference(reference));

    return repo.insertBooking({
      id: newId(),
      reference,
      userId,
      tierId,
      quantity,
      amountCents: tier.priceCents * quantity,
      status: 'pending',
      createdAt: new Date().toISOString(),
    });
  }

  async function getBooking(userId, reference) {
    return loadOwnBooking(userId, reference);
  }

  async function pay(userId, reference, input) {
    const booking = await loadOwnBooking(userId, reference);
    // Ask the state machine FIRST, so a cancelled or already-paid booking is
    // refused before we ever touch the card.
    assertTransition(booking.status, 'paid');

    const result = await payments.charge({
      amountCents: booking.amountCents,
      reference: booking.reference,
      token: input.paymentToken,
    });
    if (!result.approved) {
      // The booking stays pending, so the attendee can try again.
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

    const tier = await repo.getTier(booking.tierId);
    await repo.updateTier(tier.id, { sold: tier.sold - booking.quantity });
    return repo.updateBooking(booking.reference, { status: 'cancelled' });
  }

  return { book, getBooking, pay, cancel };
}
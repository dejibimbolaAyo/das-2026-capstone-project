// Tickets and the door: a paid booking gets a signed token for its QR code, and
// assigned staff scan it to admit the attendee.
//
// Admitting someone is one atomic step (`transitionBooking` from paid to
// checked_in). If two staff scan the same code at the same moment, the database
// lets only one of them change the row; the other is told it was already used.

import { DomainError } from '../domain/errors.js';
import { requireText } from '../domain/validation.js';
import { systemClock } from '../lib/clock.js';
import { signTicket, verifyTicket } from '../lib/ticketToken.js';
import { requireActor } from './eventService.js';

const HAS_TICKET = new Set(['paid', 'checked_in']);

export function createCheckinService({ repository, ticketSecret, clock = systemClock }) {
  async function findBooking(reference) {
    return repository.findBookingByReference(String(reference).toUpperCase());
  }

  // Why a booking cannot be admitted, as an error.
  function rejection(booking) {
    if (booking.status === 'checked_in') {
      return new DomainError('ALREADY_CHECKED_IN', `This ticket was already used at ${booking.checkedInAt}`);
    }
    if (booking.status === 'cancelled' || booking.status === 'refunded') {
      return new DomainError('TICKET_CANCELLED', 'This booking was cancelled, so the ticket is not valid');
    }
    return new DomainError('INVALID_STATE', `A ${booking.status} booking cannot be checked in`);
  }

  return {
    // The token to show as a QR code. It is the same every time for a booking.
    async issueTicket(actorId, reference) {
      const userId = requireActor(actorId);
      const booking = await findBooking(reference);
      if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
      if (booking.userId !== userId) {
        throw new DomainError('FORBIDDEN', 'Only the person who made this booking can do that');
      }
      if (!HAS_TICKET.has(booking.status)) {
        throw new DomainError('INVALID_STATE', 'Only a paid booking has a ticket');
      }
      return {
        reference: booking.reference,
        token: signTicket({ reference: booking.reference, issuedAt: booking.paidAt }, ticketSecret),
      };
    },

    async checkIn(staffId, input) {
      const userId = requireActor(staffId);
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new DomainError('VALIDATION', 'Request body must be a JSON object');
      }
      const token = requireText(input.token, 'token');
      const eventId = requireText(input.eventId, 'eventId');

      // Checked first, so staff who are not assigned learn nothing about any ticket.
      if (!(await repository.isStaffAssigned(eventId, userId))) {
        throw new DomainError('FORBIDDEN', 'You are not assigned to this event');
      }

      const ticket = verifyTicket(token, ticketSecret);
      const booking = ticket && (await findBooking(ticket.reference));
      if (!booking) throw new DomainError('INVALID_TICKET', 'This ticket is not valid');
      if (booking.eventId !== eventId) {
        throw new DomainError('WRONG_EVENT', 'This ticket is for a different event');
      }
      if (booking.status !== 'paid') throw rejection(booking);

      const admitted = await repository.transitionBooking('paid', {
        ...booking,
        status: 'checked_in',
        checkedInAt: clock.now().toISOString(),
      });
      if (!admitted) throw rejection(await findBooking(booking.reference));

      const tier = await repository.findTier(admitted.tierId);
      return {
        reference: admitted.reference,
        quantity: admitted.quantity,
        tierName: tier?.name,
        checkedInAt: admitted.checkedInAt,
      };
    },
  };
}

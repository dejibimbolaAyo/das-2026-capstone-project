// Build 11: ticket codes and the door.
//
//   issueTicket   an attendee asks for the signed code of their own paid booking
//   assignStaff   an organizer lets a staff account scan their event
//   scan          staff present a code; it admits the booking or says exactly why not
//
// The order of the checks in scan() matters: who you are and whether you work at
// this event are checked BEFORE anything is said about the code, so a stranger
// cannot use the scanner to find out which codes are real.

import { DomainError } from '../domain/errors.js';
import { requireText } from '../domain/validation.js';
import { signTicket, verifyTicket } from '../lib/ticketToken.js';
import { requireActor } from './eventService.js';

export function createCheckinService({ repository, ticketSecret, now = () => new Date() }) {
  async function requireAssigned(staffId, eventId) {
    if (!(await repository.isStaffAssigned(eventId, staffId))) {
      throw new DomainError('FORBIDDEN', 'You are not assigned to scan tickets for this event');
    }
  }

  return {
    // The code for the QR. Only the person who made a paid booking can ask for it.
    async issueTicket(actorId, reference) {
      const userId = requireActor(actorId);
      const booking = await repository.findBookingByReference(String(reference).toUpperCase());
      if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
      if (booking.userId !== userId) {
        throw new DomainError('FORBIDDEN', 'Only the person who made this booking can do that');
      }
      if (booking.status !== 'paid' && booking.status !== 'checked_in') {
        throw new DomainError('INVALID_STATE', 'A ticket is only available for a paid booking');
      }
      return { reference: booking.reference, code: signTicket(booking.reference, ticketSecret, { now: () => now().getTime() }) };
    },

    // The events this staff account may scan, soonest first.
    async listAssignedEvents(staffId) {
      const events = await repository.listEventsForStaff(requireActor(staffId));
      return events.map(({ id, title, city, venue, startsAt }) => ({ id, title, city, venue, startsAt }));
    },

    async assignStaff(organizerId, eventId, input) {
      const actor = requireActor(organizerId);
      const event = await repository.findEvent(requireText(eventId, 'eventId'));
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
      if (event.organizerId !== actor) {
        throw new DomainError('FORBIDDEN', 'Only the organizer of this event can change it');
      }
      const email = requireText(input?.email, 'email').toLowerCase();
      const user = await repository.findUserByEmail(email);
      if (!user || user.role !== 'staff') {
        throw new DomainError('NOT_FOUND', 'No staff account has that email');
      }
      await repository.assignStaff(event.id, user.id);
      return { eventId: event.id, staffId: user.id };
    },

    async scan(staffId, input) {
      const actor = requireActor(staffId);
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new DomainError('VALIDATION', 'Request body must be a JSON object');
      }
      const eventId = requireText(input.eventId, 'eventId');
      const code = requireText(input.code, 'code');

      const event = await repository.findEvent(eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
      await requireAssigned(actor, event.id);

      // 1. Is it a code we signed? Edited and made-up codes stop here.
      const ticket = verifyTicket(code, ticketSecret);
      if (!ticket) throw new DomainError('INVALID_TICKET', 'This code is not a valid ticket');
      const booking = await repository.findBookingByReference(ticket.reference);
      if (!booking) throw new DomainError('INVALID_TICKET', 'This code is not a valid ticket');

      // 2. Is it for THIS event?
      if (booking.eventId !== event.id) {
        throw new DomainError('WRONG_EVENT', 'This ticket is for a different event');
      }

      const alreadyUsed = () =>
        new DomainError('ALREADY_USED', `This ticket was already scanned at ${booking.checkedInAt}`);

      // 3. Is it still a good ticket?
      if (booking.status === 'checked_in') throw alreadyUsed();
      if (booking.status !== 'paid') {
        throw new DomainError('TICKET_VOID', `This booking is ${booking.status}, so the ticket is not valid`);
      }

      // 4. Admit it. One atomic step decides: of two scans at the same moment,
      // exactly one changes the row. The other is told it was a duplicate.
      const checkedInAt = now().toISOString();
      if (!(await repository.checkInBooking(booking.reference, checkedInAt))) {
        const current = await repository.findBookingByReference(booking.reference);
        if (current?.status === 'checked_in') {
          booking.checkedInAt = current.checkedInAt;
          throw alreadyUsed();
        }
        // It changed to something else in between (cancelled or refunded).
        throw new DomainError('TICKET_VOID', `This booking is ${current?.status ?? 'gone'}, so the ticket is not valid`);
      }

      const tier = await repository.findTier(booking.tierId);
      return { reference: booking.reference, quantity: booking.quantity, tierName: tier?.name, checkedInAt };
    },
  };
}

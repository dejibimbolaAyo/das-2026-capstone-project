import { createHash, timingSafeEqual } from 'node:crypto';
import { assertTransition } from '../domain/bookingStateMachine.js';
import { DomainError } from '../domain/errors.js';
import { verifyTicket } from '../lib/tickets.js';

const hashToken = (token) => createHash('sha256').update(token).digest();

export function createCheckinService({ repository, ticketSecret, now = () => new Date() }) {
  return {
    async checkIn(staffId, token) {
      const payload = verifyTicket(token, ticketSecret);
      if (!payload) throw new DomainError('INVALID_TICKET', 'Ticket signature or payload is invalid');

      const ticket = await repository.findTicketById(payload.ticketId);
      if (!ticket) throw new DomainError('INVALID_TICKET', 'Ticket is not registered');
      const storedHash = Buffer.from(ticket.tokenHash, 'hex');
      const submittedHash = hashToken(token);
      if (storedHash.length !== submittedHash.length || !timingSafeEqual(storedHash, submittedHash) ||
          ticket.bookingRef !== payload.bookingRef || ticket.createdAt !== payload.issuedAt) {
        throw new DomainError('INVALID_TICKET', 'Ticket signature or payload is invalid');
      }

      const booking = await repository.findBookingByReference(payload.bookingRef);
      if (!booking || booking.eventId !== payload.eventId || ticket.bookingRef !== booking.reference) {
        throw new DomainError('INVALID_TICKET', 'Ticket does not match a booking');
      }
      if (!(await repository.isEventStaff(payload.eventId, staffId))) {
        throw new DomainError('FORBIDDEN', 'You are not assigned to check in guests for this event');
      }
      if (booking.status !== 'paid' && booking.status !== 'checked_in') {
        throw new DomainError('FORBIDDEN', 'Only paid bookings can be checked in');
      }
      if (booking.status === 'paid') assertTransition(booking.status, 'checked_in');

      const result = await repository.checkInTicket({
        ticketId: ticket.id,
        bookingRef: booking.reference,
        checkedInAt: now().toISOString(),
      });
      if (result.status === 'already_used') {
        throw new DomainError('ALREADY_USED', `Ticket was already used at ${result.checkedInAt}`);
      }
      if (result.status === 'invalid_booking') {
        throw new DomainError('FORBIDDEN', 'Only paid bookings can be checked in');
      }
      if (result.status !== 'checked_in') throw new DomainError('INVALID_TICKET', 'Ticket could not be checked in');
      return { bookingRef: booking.reference, eventId: booking.eventId, status: 'checked_in', checkedInAt: result.checkedInAt };
    },
  };
}

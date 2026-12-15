import { DomainError } from '../domain/errors.js';
import { signTicket, verifyTicket } from '../lib/ticketToken.js';

export function createCheckinService({ repository, ticketSecret, now = () => new Date() }) {
  const invalid = () => new DomainError('INVALID_TICKET', 'This code is not a valid ticket.');
  const used = (booking) =>
    new DomainError('ALREADY_CHECKED_IN', `This ticket was already used at ${booking.checkedInAt}.`);
  const notActive = () =>
    new DomainError('TICKET_NOT_ACTIVE', 'This booking is unpaid, cancelled or refunded.');

  return {
    // The route has already checked that the booking belongs to the caller.
    issueTicket(booking) {
      if (booking.status !== 'paid' && booking.status !== 'checked_in') throw notActive();
      return { reference: booking.reference, code: signTicket(booking.reference, ticketSecret) };
    },

    async checkIn({ eventId, code } = {}) {
      if (typeof eventId !== 'string' || typeof code !== 'string') {
        throw new DomainError('VALIDATION', 'eventId and code are required.');
      }
      const claims = verifyTicket(code, ticketSecret);
      if (!claims) throw invalid();

      const booking = await repository.findBookingByReference(claims.reference);
      if (!booking) throw invalid();
      if (booking.eventId !== eventId) {
        throw new DomainError('WRONG_EVENT', 'This ticket is for a different event.');
      }
      if (booking.status === 'checked_in') throw used(booking);
      if (booking.status !== 'paid') throw notActive();

      const checkedInAt = now().toISOString();
      const admitted = await repository.checkInBooking({ reference: booking.reference, checkedInAt });
      if (!admitted) {
        // Someone else changed the booking between our read and our write.
        const latest = await repository.findBookingByReference(booking.reference);
        throw latest?.status === 'checked_in' ? used(latest) : notActive();
      }
      return { reference: booking.reference, status: 'checked_in', checkedInAt, quantity: booking.quantity };
    },
  };
}
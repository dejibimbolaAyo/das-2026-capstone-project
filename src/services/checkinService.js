import { DomainError } from '../domain/errors.js';
import { verifyTicket } from '../lib/ticketToken.js';

export function createCheckinService({ repository, ticketSecret, now = () => new Date() }) {
  return {
    async checkin(actorRole, eventId, code) {
      if (actorRole !== 'staff') throw new DomainError('FORBIDDEN', 'Only staff accounts can check in tickets');
      if (!ticketSecret) throw new DomainError('INVALID', 'Ticket signing is not configured');
      const claims = verifyTicket(code, ticketSecret);
      if (!claims) throw new DomainError('INVALID', 'The ticket code is invalid');

      const booking = await repository.findBookingByReference(claims.ref);
      if (!booking) throw new DomainError('INVALID', 'The ticket code is invalid');
      if (booking.status === 'cancelled' || booking.status === 'refunded') {
        throw new DomainError('INVALID', 'This booking is cancelled or refunded');
      }
      if (booking.eventId !== eventId) throw new DomainError('INVALID', 'The ticket is for a different event');

      const nowValue = now instanceof Date ? now : now();
      const checkedInAt = (nowValue instanceof Date ? nowValue : new Date(nowValue)).toISOString();
      const result = await repository.checkInBooking(claims.ref, eventId, checkedInAt);
      if (result.outcome === 'duplicate') {
        throw new DomainError('DUPLICATE', `This ticket was already used at ${result.checkedInAt}`);
      }
      if (result.outcome !== 'checked_in') throw new DomainError('INVALID', 'This ticket cannot be checked in');
      return {
        admitted: true,
        reference: booking.reference,
        eventId,
        checkedInAt,
        quantity: booking.quantity,
      };
    },
  };
}

import { DomainError } from '../domain/errors.js';
import { verifyTicketToken } from '../lib/ticketToken.js';

export function createCheckinService({ repository, ticketSecret, now = () => new Date() }) {
  return {
    async checkIn(input) {
      const { code, eventId } = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
      if (typeof code !== 'string' || !code.trim() || typeof eventId !== 'string' || !eventId.trim()) {
        throw new DomainError('VALIDATION', 'code and eventId are required');
      }

      const ticket = verifyTicketToken(code.trim(), ticketSecret, { now: () => now().getTime() });
      if (!ticket) throw new DomainError('INVALID_TICKET', 'This ticket code is invalid');

      const booking = await repository.findBookingByReference(ticket.reference);
      if (!booking || booking.eventId !== eventId.trim()) {
        throw new DomainError('INVALID_TICKET', 'This ticket is not valid for this event');
      }
      if (booking.status === 'cancelled' || booking.status === 'refunded') {
        throw new DomainError('INVALID_TICKET', 'Cancelled or refunded tickets cannot be checked in');
      }
      if (booking.status === 'checked_in') {
        throw new DomainError('ALREADY_CHECKED_IN', 'This ticket was already checked in', {
          checkedInAt: booking.checkedInAt,
        });
      }
      if (booking.status !== 'paid') {
        throw new DomainError('INVALID_TICKET', 'Only paid tickets can be checked in');
      }

      const checkedInAt = now().toISOString();
      const updated = await repository.checkInBooking(booking.reference, eventId.trim(), checkedInAt);
      if (!updated) {
        const latest = await repository.findBookingByReference(booking.reference);
        if (latest?.status === 'checked_in') {
          throw new DomainError('ALREADY_CHECKED_IN', 'This ticket was already checked in', {
            checkedInAt: latest.checkedInAt,
          });
        }
        throw new DomainError('INVALID_TICKET', 'This ticket can no longer be checked in');
      }
      return { reference: booking.reference, eventId: booking.eventId, status: 'checked_in', checkedInAt };
    },
  };
}

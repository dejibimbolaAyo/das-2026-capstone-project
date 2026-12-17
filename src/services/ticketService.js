import { createHash } from 'node:crypto';
import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { signTicket } from '../lib/tickets.js';

const hashToken = (token) => createHash('sha256').update(token).digest('hex');

export function createTicketService({ repository, ticketSecret, now = () => new Date() }) {
  return {
    async issue(actorId, reference) {
      const booking = await repository.findBookingByReference(String(reference).toUpperCase());
      if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
      if (booking.userId !== actorId) {
        throw new DomainError('FORBIDDEN', 'Only the person who made this booking can get its ticket');
      }
      if (booking.status !== 'paid') {
        throw new DomainError('INVALID_STATE', 'A ticket is available only for a paid booking');
      }

      let record = await repository.findTicketByBookingRef(booking.reference);
      if (!record) {
        const candidate = {
          id: newId(),
          bookingRef: booking.reference,
          createdAt: now().toISOString(),
        };
        const candidateToken = signTicket({
          ticketId: candidate.id,
          eventId: booking.eventId,
          bookingRef: booking.reference,
          issuedAt: candidate.createdAt,
        }, ticketSecret);
        record = await repository.insertTicketIfAbsent({
          ...candidate,
          tokenHash: hashToken(candidateToken),
        });
      }
      const token = signTicket({
        ticketId: record.id,
        eventId: booking.eventId,
        bookingRef: booking.reference,
        issuedAt: record.createdAt,
      }, ticketSecret);
      if (hashToken(token) !== record.tokenHash) {
        throw new DomainError('INVALID_TICKET', 'Ticket record does not match its signed token');
      }
      return { token };
    },
  };
}

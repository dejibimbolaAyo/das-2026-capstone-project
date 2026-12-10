
import { DomainError } from '../domain/errors.js';
import { verifyTicketToken } from '../lib/ticketToken.js';

export async function checkInTicket(repository, token, eventId) {
  if (typeof eventId !== 'string' || !eventId.trim()) {
    throw new DomainError(
      'VALIDATION',
      'The event ID is required.'
    );
  }

  const payload = verifyTicketToken(token);

  const booking = await repository.getBookingByReference(
    payload.reference
  );

  if (!booking) {
    throw new DomainError('NOT_FOUND', 'Booking not found.');
  }

  if (booking.eventId !== eventId.trim()) {
    throw new DomainError(
      'WRONG_EVENT',
      'This ticket belongs to a different event.'
    );
  }

  const result = await repository.checkInBookingAtomically(
    payload.reference,
    new Date().toISOString()
  );

  if (result.success) {
    return {
      success: true,
      message: 'Ticket checked in successfully.',
      checkedInAt: result.booking.checkedInAt,
      reference: result.booking.reference,
    };
  }

  if (result.reason === 'NOT_FOUND') {
    throw new DomainError('NOT_FOUND', 'Booking not found.');
  }

  if (result.reason === 'NOT_PAID') {
    throw new DomainError(
      'INVALID_TICKET',
      'This ticket is not paid, or has been cancelled or refunded.'
    );
  }

  if (result.reason === 'ALREADY_CHECKED_IN') {
    throw new DomainError(
      'ALREADY_CHECKED_IN',
      `This ticket was already checked in at ${result.checkedInAt}.`
    );
  }

  throw new DomainError(
    'INVALID_TICKET',
    'This ticket cannot be checked in.'
  );
}

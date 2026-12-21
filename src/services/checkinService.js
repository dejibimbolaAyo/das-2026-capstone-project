
import { DomainError } from '../domain/errors.js';
import { verifyTicketToken } from '../lib/ticketToken.js';

export function createCheckinService({
  repository,
  ticketSecret,
  now = () => new Date(),
}) {
  return {
    async checkIn(input) {
      if (
        !input ||
        typeof input !== 'object' ||
        Array.isArray(input)
      ) {
        throw new DomainError('VALIDATION', 'Request body must be a JSON object');
      }

      const { token, eventId } = input;

      if (
        typeof token !== 'string' ||
        token.trim() === '' ||
        typeof eventId !== 'string' ||
        eventId.trim() === ''
      ) {
        throw new DomainError('VALIDATION', 'A ticket token and event ID are required');
      }

      const claims = verifyTicketToken(token, ticketSecret);

      if (!claims) {
        throw new DomainError('INVALID', 'This ticket is invalid');
      }

      const booking = await repository.findBookingByReference(
        claims.bookingReference,
      );

      if (!booking) {
        throw new DomainError('INVALID', 'This ticket is invalid');
      }

      if (booking.eventId !== eventId) {
        throw new DomainError('INVALID', 'This ticket belongs to a different event');
      }

      if (booking.status === 'checked_in') {
        throw new DomainError(
          'ALREADY_CHECKED_IN',
          'This ticket has already been used',
          { checkedInAt: booking.checkedInAt ?? null },
        );
      }

      if (booking.status !== 'paid') {
        throw new DomainError('INVALID', 'This booking is not eligible for check-in');
      }

      const checkedInAt = now().toISOString();

      const updated = await repository.checkInBooking(
        booking.reference,
        eventId,
        checkedInAt,
      );

      if (!updated) {
        const latest = await repository.findBookingByReference(
          booking.reference,
        );

        if (latest?.status === 'checked_in') {
          throw new DomainError(
            'ALREADY_CHECKED_IN',
            'This ticket has already been used',
            { checkedInAt: latest.checkedInAt ?? null },
          );
        }

        throw new DomainError('INVALID', 'This ticket is no longer eligible for check-in');
      }

      return {
        reference: updated.reference,
        status: updated.status,
        checkedInAt: updated.checkedInAt,
      };
    },
  };
}

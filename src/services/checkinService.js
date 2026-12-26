import { DomainError } from '../domain/errors.js';
import { Clock } from '../lib/clock.js';
import { TicketTokenError, verifyTicketToken } from '../lib/ticketToken.js';

export class CheckinService {
  constructor(repository, clock = new Clock()) {
    this.repository = repository;
    this.clock = clock;
  }

  async checkIn(code, eventId) {
    if (typeof eventId !== 'string' || eventId.trim() === '') {
      throw new DomainError('VALIDATION', 'Event is required');
    }

    let payload;
    try {
      payload = verifyTicketToken(code);
    } catch (error) {
      if (error instanceof TicketTokenError) {
        throw new DomainError('INVALID', 'Ticket code is invalid');
      }
      throw error;
    }

    const booking = await this.repository.getBookingByReference(payload.bookingReference);
    if (!booking) throw new DomainError('INVALID', 'Ticket code is invalid');
    if (booking.status !== 'paid') {
      throw new DomainError('INVALID_STATE', 'Only paid bookings can be checked in');
    }
    const tier = await this.repository.getTier(booking.tierId);
    if (!tier || tier.eventId !== eventId) {
      throw new DomainError('INVALID', 'Ticket is for a different event');
    }

    const checkedInAt = this.clock.now().toISOString();
    const checkedIn = await this.repository.checkInBooking(
      payload.bookingReference,
      checkedInAt,
    );
    if (checkedIn) {
      return {
        bookingReference: payload.bookingReference,
        checkedInAt,
      };
    }

    const currentBooking = await this.repository.getBookingByReference(
      payload.bookingReference,
    );
    if (!currentBooking) throw new DomainError('INVALID', 'Ticket code is invalid');
    if (currentBooking.checkedInAt) {
      throw new DomainError(
        'DUPLICATE_CHECKIN',
        `Ticket was already checked in at ${currentBooking.checkedInAt}`,
        { checkedInAt: currentBooking.checkedInAt },
      );
    }
    if (currentBooking.status !== 'paid') {
      throw new DomainError('INVALID_STATE', 'Only paid bookings can be checked in');
    }
    throw new DomainError('INVALID_STATE', 'Ticket could not be checked in');
  }
}

export default CheckinService;

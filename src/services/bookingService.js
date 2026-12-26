import { DomainError } from '../domain/errors.js';
import { newId, referenceCode } from '../domain/ids.js';
import { assertTransition } from '../domain/bookingStateMachine.js';
import { calculateRefund } from '../domain/refundPolicy.js';
import { Clock } from '../lib/clock.js';
import { signTicketToken } from '../lib/ticketToken.js';

export const MAX_TICKETS_PER_BOOKING = 10;
export const HOLD_TIME_MS = 10 * 60 * 1000;

export class BookingService {
  constructor(repository, paymentGateway, clock = new Clock()) {
    this.repository = repository;
    this.paymentGateway = paymentGateway;
    this.clock = clock;
    this.onSeatsFreed = undefined;
  }

  async book(tierId, userId, quantity) {
    if (typeof userId !== 'string' || userId.trim() === '') {
      throw new DomainError('VALIDATION', 'User ID is required');
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_TICKETS_PER_BOOKING) {
      throw new DomainError('VALIDATION', `quantity must be between 1 and ${MAX_TICKETS_PER_BOOKING}`);
    }
    const tier = await this.repository.getTier(tierId);
    if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
    if (typeof this.repository.reserveSeats === 'function') {
      await this.repository.reserveSeats(tierId, quantity);
    } else {
      const left = tier.capacity - tier.sold;
      if (left < quantity) {
        const message = left === 0 ? `${tier.name} is sold out` : `Only ${left} ticket(s) left in ${tier.name}`;
        throw new DomainError('SOLD_OUT', message, { seatsLeft: left });
      }
      tier.sold += quantity;
      await this.repository.saveTier(tier);
    }
    let reference;
    do {
      reference = referenceCode();
    } while (await this.repository.getBookingByReference(reference));

    const booking = {
      id: newId(),
      reference,
      userId: userId.trim(),
      tierId,
      quantity,
      amountCents: tier.priceCents * quantity,
      status: 'pending',
      createdAt: this.clock.now().toISOString(),
      expiresAt: new Date(this.clock.now().getTime() + HOLD_TIME_MS).toISOString(),
    };
    await this.repository.saveBooking(booking);
    return booking;
  }

  async listForUser(userId) {
    if (typeof userId !== 'string' || userId.trim() === '') {
      throw new DomainError('VALIDATION', 'User ID is required');
    }
    const bookings = await this.repository.listBookings();
    return Promise.all(bookings
      .filter((booking) => booking.userId === userId.trim())
      .map(async (booking) => {
        const tier = await this.repository.getTier(booking.tierId);
        if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
        const event = await this.repository.getEvent(tier.eventId);
        if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
        const { userId: _userId, ...safeBooking } = booking;
        return {
          ...safeBooking,
          ...(booking.status === 'paid'
            ? { ticketCode: signTicketToken(booking.reference) }
            : {}),
          event: {
            id: event.id,
            title: event.title,
            startsAt: event.startsAt,
          },
          tier: {
            id: tier.id,
            name: tier.name,
          },
        };
      }));
  }

  async pay(reference, userId, payment = {}) {
    if (typeof userId !== 'string' || userId.trim() === '') {
      throw new DomainError('VALIDATION', 'User ID is required');
    }
    const booking = await this.repository.getBookingByReference(reference);
    if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
    if (booking.userId !== userId.trim()) {
      throw new DomainError('NOT_FOUND', 'Booking not found');
    }
    if (booking.status === 'paid') {
      throw new DomainError('INVALID_TRANSITION', 'Booking is already paid');
    }
    if (booking.status === 'cancelled') {
      const createdAt = new Date(booking.createdAt);
      const now = this.clock.now();
      if (!Number.isNaN(createdAt.getTime())
        && now.getTime() - createdAt.getTime() > HOLD_TIME_MS) {
        throw new DomainError('BOOKING_EXPIRED', 'This booking hold has expired');
      }
    }
    if (booking.status === 'pending') {
      const createdAt = new Date(booking.createdAt);
      const now = this.clock.now();
      if (!Number.isNaN(createdAt.getTime())
        && now.getTime() - createdAt.getTime() > HOLD_TIME_MS) {
        if (typeof this.repository.compareAndSetBookingStatus === 'function') {
          await this.repository.compareAndSetBookingStatus(reference, 'pending', 'cancelled');
        } else {
          booking.status = 'cancelled';
          await this.repository.saveBooking(booking);
        }
        if (typeof this.repository.releaseSeats === 'function') {
          await this.repository.releaseSeats(booking.tierId, booking.quantity);
        }
        if (typeof this.onSeatsFreed === 'function') {
          await this.onSeatsFreed(booking.tierId);
        }
        throw new DomainError('BOOKING_EXPIRED', 'This booking hold has expired');
      }
    }
    assertTransition(booking.status, 'paid');

    const result = await this.paymentGateway.charge({
      decline: payment.decline === true || payment.declined === true
        || payment.outcome === 'declined'
        || payment.mockCard === 'declined'
        || payment.card === 'declined',
    });
    if (!result.success) {
      throw new DomainError('PAYMENT_DECLINED', 'Mock payment was declined');
    }
    booking.status = 'paid';
    await this.repository.saveBooking(booking);
    return booking;
  }

  async cancel(reference, userId) {
    if (typeof userId !== 'string' || userId.trim() === '') {
      throw new DomainError('VALIDATION', 'User ID is required');
    }
    const booking = await this.repository.getBookingByReference(reference);
    if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
    if (booking.userId !== userId.trim()) {
      throw new DomainError('NOT_FOUND', 'Booking not found');
    }
    if (booking.status !== 'pending' && booking.status !== 'paid') {
      throw new DomainError('INVALID_TRANSITION', `Cannot cancel a ${booking.status} booking`);
    }
    const originalStatus = booking.status;
    const nextStatus = originalStatus === 'paid' ? 'refunded' : 'cancelled';
    assertTransition(originalStatus, nextStatus);

    let refundCents = 0;
    if (originalStatus === 'paid') {
      const tier = await this.repository.getTier(booking.tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      const event = await this.repository.getEvent(tier.eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
      refundCents = calculateRefund({
        amountCents: booking.amountCents,
        startsAt: event.startsAt,
        now: this.clock.now(),
      });
    }

    if (typeof this.repository.compareAndSetBookingStatus === 'function') {
      const changed = await this.repository.compareAndSetBookingStatus(
        reference,
        originalStatus,
        nextStatus,
      );
      if (!changed) {
        throw new DomainError('INVALID_TRANSITION', `Cannot cancel a ${booking.status} booking`);
      }
    } else {
      booking.status = nextStatus;
      await this.repository.saveBooking(booking);
    }

    if (originalStatus === 'paid') {
      if (typeof this.paymentGateway?.refund === 'function') {
        const refund = await this.paymentGateway.refund({
          amountCents: refundCents,
          bookingReference: reference,
        });
        if (!refund?.success) {
          throw new DomainError('REFUND_FAILED', 'Mock refund failed');
        }
      }
    }

    let released = false;
    if (typeof this.repository.releaseSeats === 'function') {
      released = await this.repository.releaseSeats(booking.tierId, booking.quantity);
    } else {
      const tier = await this.repository.getTier(booking.tierId);
      if (tier && tier.sold >= booking.quantity) {
        tier.sold -= booking.quantity;
        await this.repository.saveTier(tier);
        released = true;
      }
    }
    if (!released) {
      throw new DomainError('INVALID_STATE', 'Booking seats could not be released');
    }
    if (typeof this.onSeatsFreed === 'function') {
      await this.onSeatsFreed(booking.tierId);
    }

    booking.status = nextStatus;
    if (booking.status === 'refunded') booking.refundCents = refundCents;
    await this.repository.saveBooking(booking);
    return booking;
  }
}

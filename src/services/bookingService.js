// Booking rules for the API: book, pay (mock), cancel.
//
// Overselling (Build 5): in Build 4 we read the tier, checked for room, and then
// saved `sold + quantity`. With an `await` between the read and the save, fifty
// requests could all read "1 seat left" and all succeed. Now the repository
// checks and takes the seats in one atomic step (`reserveSeats`), and the
// number of rows it changed tells us whether we won the seat.

import { assertTransition } from '../domain/bookingStateMachine.js';
import { DomainError } from '../domain/errors.js';
import { newId, referenceCode } from '../domain/ids.js';
import { refundFor } from '../domain/refundPolicy.js';
import { requireQuantity, requireText, soldOutError } from '../domain/validation.js';
import { requireActor } from './eventService.js';
import { clock as defaultClock } from '../lib/clock.js';

const BOOKING_HOLD_MS = 10 * 60 * 1000;
const WAITLIST_OFFER_MS = 15 * 60 * 1000;

function dateValue(value) {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new TypeError('The clock must return a valid date');
  return date;
}

function toPublicBooking(booking) {
  const { id, userId, chargeId, ...visible } = booking;
  return visible;
}

export function createBookingService({ repository, paymentGateway, clock = defaultClock }) {
  const currentTime = () => dateValue(clock.now());

  async function getOwnBooking(actorId, reference) {
    const booking = await repository.findBookingByReference(String(reference).toUpperCase());
    if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
    if (booking.userId !== actorId) {
      throw new DomainError('FORBIDDEN', 'Only the person who made this booking can do that');
    }
    return booking;
  }

  async function uniqueReference() {
    let reference;
    do {
      reference = referenceCode();
    } while (await repository.findBookingByReference(reference));
    return reference;
  }

  async function offerNext(tierId, at) {
    const offeredAt = dateValue(at);
    return repository.createNextWaitlistOffer({
      id: newId(),
      tierId,
      offeredAt: offeredAt.toISOString(),
      expiresAt: new Date(offeredAt.getTime() + WAITLIST_OFFER_MS).toISOString(),
    });
  }

  async function releaseAndOffer(booking, at) {
    await repository.releaseSeats(booking.tierId, booking.quantity);
    await offerNext(booking.tierId, at);
  }

  async function expirePendingBooking(booking, at) {
    const cancelled = { ...booking, status: 'cancelled', cancelledAt: dateValue(at).toISOString() };
    const saved = await repository.updateBookingIfStatus(cancelled, 'pending');
    if (!saved) return false;
    await releaseAndOffer(booking, at);
    return true;
  }

  async function expireOffers(at) {
    const now = dateValue(at);
    const expired = await repository.listExpiredWaitlistOffers(now);
    for (const offer of expired) {
      const saved = await repository.expireWaitlistOffer(offer.id, now);
      if (saved) await offerNext(offer.tierId, now);
    }
  }

  return {
    async book(actorId, input) {
      const userId = requireActor(actorId);
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new DomainError('VALIDATION', 'Request body must be a JSON object');
      }
      const { tierId, quantity } = input;
      requireText(tierId, 'tierId');
      requireQuantity(quantity);

      const tier = await repository.findTier(tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      const event = await repository.findEvent(tier.eventId);
      if (!event || event.status !== 'published') {
        throw new DomainError('INVALID_STATE', 'This event is not open for booking');
      }

      // One atomic step decides who gets the seats. No check before it: a check
      // here would read a number that may already be out of date.
      if (!(await repository.reserveSeats(tierId, quantity))) {
        // Read again only to say how many seats are left in the message.
        throw soldOutError((await repository.findTier(tierId)) ?? tier);
      }

      const booking = {
        id: newId(),
        reference: await uniqueReference(),
        userId,
        eventId: event.id,
        tierId,
        quantity,
        amountCents: tier.priceCents * quantity,
        status: 'pending',
        createdAt: currentTime().toISOString(),
      };
      try {
        return toPublicBooking(await repository.insertBooking(booking));
      } catch (error) {
        // The seats are ours but the booking was not saved: give them back.
        await repository.releaseSeats(tierId, quantity);
        throw error;
      }
    },

    // The caller's own bookings, newest first, each with enough about the event
    // and tier to show a ticket without another request.
    async listMine(actorId) {
      const bookings = await repository.listBookingsForUser(requireActor(actorId));
      return Promise.all(
        bookings.map(async (booking) => {
          const [event, tier] = await Promise.all([
            repository.findEvent(booking.eventId),
            repository.findTier(booking.tierId),
          ]);
          return {
            ...toPublicBooking(booking),
            event: event && { title: event.title, city: event.city, venue: event.venue, startsAt: event.startsAt },
            tierName: tier?.name,
          };
        }),
      );
    },

    async getBooking(actorId, reference) {
      return toPublicBooking(await getOwnBooking(requireActor(actorId), reference));
    },

    async pay(actorId, reference, input) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
      const at = currentTime();
      const isPastHold = Date.parse(booking.createdAt) < at.getTime() - BOOKING_HOLD_MS;
      if (booking.status === 'pending' && isPastHold) {
        await expirePendingBooking(booking, at);
        throw new DomainError('BOOKING_EXPIRED', 'This unpaid booking has expired');
      }
      if (booking.status === 'cancelled' && isPastHold && booking.cancelledAt &&
          Date.parse(booking.cancelledAt) >= Date.parse(booking.createdAt) + BOOKING_HOLD_MS) {
        throw new DomainError('BOOKING_EXPIRED', 'This unpaid booking has expired');
      }
      // Paying a paid or cancelled booking is refused before any money moves.
      assertTransition(booking.status, 'paid');
      const paymentToken = requireText(input?.paymentToken, 'paymentToken');

      // The booking reference is the idempotency key: even if two pay requests
      // race past the check above, the gateway charges only once.
      const charge = await paymentGateway.charge({
        amountCents: booking.amountCents,
        paymentToken,
        idempotencyKey: booking.reference,
      });
      if (charge.status !== 'succeeded') {
        // The booking stays pending, so the attendee can try again.
        throw new DomainError('PAYMENT_DECLINED', 'The card was declined. Try another card.');
      }

      const paid = { ...booking, status: 'paid', chargeId: charge.chargeId, paidAt: at.toISOString() };
      const saved = await repository.updateBookingIfStatus(paid, 'pending');
      if (!saved) throw new DomainError('INVALID_TRANSITION', 'This booking is no longer pending');
      return toPublicBooking(saved);
    },

    async cancel(actorId, reference) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
      if (booking.status === 'cancelled' || booking.status === 'refunded') {
        return toPublicBooking(booking);
      }

      const at = currentTime();
      if (booking.status === 'pending') {
        assertTransition(booking.status, 'cancelled');
        const cancelled = { ...booking, status: 'cancelled', cancelledAt: at.toISOString() };
        const saved = await repository.updateBookingIfStatus(cancelled, 'pending');
        if (!saved) {
          const latest = await getOwnBooking(actorId, reference);
          if (latest.status === 'cancelled' || latest.status === 'refunded') return toPublicBooking(latest);
          throw new DomainError('INVALID_TRANSITION', `Cannot transition booking from ${latest.status} to cancelled`);
        }
        await releaseAndOffer(booking, at);
        return toPublicBooking(saved);
      }

      assertTransition(booking.status, 'refunded');
      const event = await repository.findEvent(booking.eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
      const refund = refundFor({ amountCents: booking.amountCents, eventStartsAt: event.startsAt, now: at });
      const refunded = {
        ...booking,
        status: 'refunded',
        refundAmountCents: refund.amountCents,
        cancelledAt: at.toISOString(),
      };
      const saved = await repository.updateBookingIfStatus(refunded, 'paid');
      if (!saved) {
        const latest = await getOwnBooking(actorId, reference);
        if (latest.status === 'refunded') return toPublicBooking(latest);
        throw new DomainError('INVALID_TRANSITION', `Cannot transition booking from ${latest.status} to refunded`);
      }
      await releaseAndOffer(booking, at);
      return toPublicBooking(saved);
    },

    async joinWaitlist(actorId, eventId, tierId, input) {
      const userId = requireActor(actorId);
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new DomainError('VALIDATION', 'Request body must be a JSON object');
      }
      requireQuantity(input.quantity);
      const tier = await repository.findTier(tierId);
      if (!tier || tier.eventId !== eventId) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      const event = await repository.findEvent(tier.eventId);
      if (!event || event.status !== 'published') {
        throw new DomainError('INVALID_STATE', 'This event is not open for booking');
      }
      if (tier.sold < tier.capacity) {
        throw new DomainError('NOT_SOLD_OUT', 'Seats are available, so book them instead');
      }
      if (await repository.findActiveWaitlistEntry(tierId, userId)) {
        throw new DomainError('ALREADY_ON_WAITLIST', 'You are already waiting for this tier');
      }
      const at = currentTime();
      const entry = await repository.insertWaitlistEntry({
        id: newId(),
        tierId,
        userId,
        quantity: input.quantity,
        status: 'waiting',
        createdAt: at.toISOString(),
      });
      if (!entry) throw new DomainError('ALREADY_ON_WAITLIST', 'You are already waiting for this tier');
      const queue = await repository.listWaitlistEntries(tierId);
      return { ...entry, position: queue.findIndex((item) => item.id === entry.id) + 1 };
    },

    async listMyWaitlistOffers(actorId) {
      return (await repository.listWaitlistOffersForUser(requireActor(actorId))).map(({ entryId, ...offer }) => offer);
    },

    async acceptWaitlistOffer(actorId, offerId) {
      const userId = requireActor(actorId);
      const offer = await repository.findWaitlistOffer(offerId);
      if (!offer) throw new DomainError('NOT_FOUND', 'Waitlist offer not found');
      if (offer.userId !== userId) throw new DomainError('FORBIDDEN', 'Only the person offered these seats can accept');
      const at = currentTime();
      if (offer.status === 'expired' || Date.parse(offer.expiresAt) <= at.getTime()) {
        const expired = await repository.expireWaitlistOffer(offer.id, at);
        if (expired) await offerNext(offer.tierId, at);
        throw new DomainError('OFFER_EXPIRED', 'This waitlist offer has expired');
      }
      if (offer.status !== 'offered') throw new DomainError('INVALID_STATE', 'This waitlist offer is no longer available');
      const tier = await repository.findTier(offer.tierId);
      const event = tier && await repository.findEvent(tier.eventId);
      if (!tier || !event) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      const booking = {
        id: newId(),
        reference: await uniqueReference(),
        userId,
        eventId: event.id,
        tierId: tier.id,
        quantity: offer.quantity,
        amountCents: tier.priceCents * offer.quantity,
        status: 'pending',
        createdAt: at.toISOString(),
      };
      const accepted = await repository.acceptWaitlistOffer(offer.id, userId, booking, at);
      if (!accepted) {
        const latest = await repository.findWaitlistOffer(offer.id);
        if (!latest || latest.status === 'expired' || Date.parse(latest.expiresAt) <= at.getTime()) {
          const expired = latest && await repository.expireWaitlistOffer(offer.id, at);
          if (expired) await offerNext(offer.tierId, at);
          throw new DomainError('OFFER_EXPIRED', 'This waitlist offer has expired');
        }
        throw new DomainError('INVALID_STATE', 'This waitlist offer is no longer available');
      }
      return toPublicBooking(accepted);
    },

    async runExpiry(now) {
      const at = dateValue(now);
      await expireOffers(at);
      const bookings = await repository.listBookings();
      let expiredCount = 0;
      for (const booking of bookings) {
        if (booking.status === 'pending' && Date.parse(booking.createdAt) < at.getTime() - BOOKING_HOLD_MS) {
          if (await expirePendingBooking(booking, at)) expiredCount += 1;
        }
      }
      return expiredCount;
    },
  };
}

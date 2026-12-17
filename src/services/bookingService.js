// Booking rules for the API: book, pay, cancel, expiry, and waitlist offers.
import { assertTransition } from '../domain/bookingStateMachine.js';
import { DomainError } from '../domain/errors.js';
import { newId, referenceCode } from '../domain/ids.js';
import { refundFor } from '../domain/refundPolicy.js';
import { requireQuantity, requireText, soldOutError } from '../domain/validation.js';
import { requireActor } from './eventService.js';

const BOOKING_HOLD_MS = 10 * 60 * 1000;
const WAITLIST_OFFER_MS = 15 * 60 * 1000;

function asDate(value) {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new TypeError('Clock must return a valid date');
  return date;
}

function toPublicBooking(booking) {
  const { id, userId, chargeId, ...visible } = booking;
  return visible;
}

export function createBookingService({ repository, paymentGateway, now = () => new Date(), clock } = {}) {
  const currentTime = () => asDate(clock ? clock.now() : now());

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
    const offeredAt = asDate(at);
    return repository.createNextWaitlistOffer({
      id: newId(),
      tierId,
      offeredAt: offeredAt.toISOString(),
      expiresAt: new Date(offeredAt.getTime() + WAITLIST_OFFER_MS).toISOString(),
    });
  }

  async function releaseSeatsAndOffer(booking, at) {
    const released = await repository.releaseSeats(booking.tierId, booking.quantity);
    if (!released) throw new Error('Booking seats could not be released');
    await offerNext(booking.tierId, at);
  }

  async function cancelPendingForExpiry(booking, at) {
    const cancelled = { ...booking, status: 'cancelled', cancelledAt: asDate(at).toISOString() };
    const saved = await repository.updateBookingIfStatus(cancelled, 'pending');
    if (!saved) return false;
    await releaseSeatsAndOffer(booking, at);
    return true;
  }

  async function expireOffers(at) {
    const instant = asDate(at);
    const offers = await repository.listExpiredWaitlistOffers(instant);
    for (const offer of offers) {
      const expired = await repository.expireWaitlistOffer(offer.id, instant);
      if (expired) await offerNext(offer.tierId, instant);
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
      if (!(await repository.reserveSeats(tierId, quantity))) {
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
        await repository.releaseSeats(tierId, quantity);
        throw error;
      }
    },

    async listMine(actorId) {
      const bookings = await repository.listBookingsForUser(requireActor(actorId));
      return Promise.all(bookings.map(async (booking) => {
        const [event, tier] = await Promise.all([
          repository.findEvent(booking.eventId),
          repository.findTier(booking.tierId),
        ]);
        return {
          ...toPublicBooking(booking),
          event: event && { title: event.title, city: event.city, venue: event.venue, startsAt: event.startsAt },
          tierName: tier?.name,
        };
      }));
    },

    async getBooking(actorId, reference) {
      return toPublicBooking(await getOwnBooking(requireActor(actorId), reference));
    },

    async pay(actorId, reference, input) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
        if (booking.status === 'cancelled' && booking.cancelledAt &&
          Date.parse(booking.cancelledAt) >= Date.parse(booking.createdAt) + BOOKING_HOLD_MS) {
        throw new DomainError('BOOKING_EXPIRED', 'This unpaid booking has expired');
      }
      assertTransition(booking.status, 'paid');
      const paymentToken = requireText(input?.paymentToken, 'paymentToken');
      const at = currentTime();
      if (Date.parse(booking.createdAt) < at.getTime() - BOOKING_HOLD_MS) {
        await cancelPendingForExpiry(booking, at);
        throw new DomainError('BOOKING_EXPIRED', 'This unpaid booking has expired');
      }

      const charge = await paymentGateway.charge({
        amountCents: booking.amountCents,
        paymentToken,
        idempotencyKey: booking.reference,
      });
      if (charge.status !== 'succeeded') {
        throw new DomainError('PAYMENT_DECLINED', 'The card was declined. Try another card.');
      }
      const paid = { ...booking, status: 'paid', chargeId: charge.chargeId, paidAt: at.toISOString() };
      const saved = await repository.updateBookingIfStatus(paid, 'pending');
      if (!saved) throw new DomainError('INVALID_TRANSITION', 'This booking is no longer pending');
      return toPublicBooking(saved);
    },

    async cancel(actorId, reference) {
      const userId = requireActor(actorId);
      const booking = await getOwnBooking(userId, reference);
      if (booking.status === 'cancelled' || booking.status === 'refunded') return toPublicBooking(booking);
      const at = currentTime();
      if (booking.status === 'pending') {
        assertTransition(booking.status, 'cancelled');
        const cancelled = { ...booking, status: 'cancelled', cancelledAt: at.toISOString() };
        const saved = await repository.updateBookingIfStatus(cancelled, 'pending');
        if (!saved) {
          const latest = await getOwnBooking(userId, reference);
          if (latest.status === 'cancelled' || latest.status === 'refunded') return toPublicBooking(latest);
          throw new DomainError('INVALID_TRANSITION', `Cannot cancel a ${latest.status} booking`);
        }
        await releaseSeatsAndOffer(booking, at);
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
        const latest = await getOwnBooking(userId, reference);
        if (latest.status === 'refunded') return toPublicBooking(latest);
        throw new DomainError('INVALID_TRANSITION', `Cannot refund a ${latest.status} booking`);
      }
      await releaseSeatsAndOffer(booking, at);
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
      const event = await repository.findEvent(eventId);
      if (!event || event.status !== 'published') throw new DomainError('INVALID_STATE', 'This event is not open for booking');
      if (tier.sold < tier.capacity) throw new DomainError('NOT_SOLD_OUT', 'Seats are available, so book them instead');
      if (await repository.findActiveWaitlistEntry(tierId, userId)) {
        throw new DomainError('ALREADY_ON_WAITLIST', 'You are already waiting for this tier');
      }
      const at = currentTime();
      const entry = await repository.insertWaitlistEntry({
        id: newId(), tierId, userId, quantity: input.quantity, status: 'waiting', createdAt: at.toISOString(),
      });
      if (!entry) throw new DomainError('ALREADY_ON_WAITLIST', 'You are already waiting for this tier');
      const waiting = await repository.listWaitlistEntries(tierId);
      return { ...entry, position: waiting.findIndex((item) => item.id === entry.id) + 1 };
    },

    async listMyWaitlistOffers(actorId) {
      const offers = await repository.listWaitlistOffersForUser(requireActor(actorId));
      return offers.map(({ entryId, ...offer }) => offer);
    },

    async acceptWaitlistOffer(actorId, offerId) {
      const userId = requireActor(actorId);
      const offer = await repository.findWaitlistOffer(offerId);
      if (!offer) throw new DomainError('NOT_FOUND', 'Waitlist offer not found');
      if (offer.userId !== userId) throw new DomainError('FORBIDDEN', 'Only the offered attendee can accept this offer');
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
      const saved = await repository.acceptWaitlistOffer(offerId, userId, booking, at);
      if (!saved) throw new DomainError('OFFER_EXPIRED', 'This waitlist offer has expired');
      return toPublicBooking(saved);
    },

    async runExpiry(nowValue) {
      const at = asDate(nowValue);
      await expireOffers(at);
      const bookings = await repository.listBookings();
      let cancelledCount = 0;
      for (const booking of bookings) {
        if (booking.status === 'pending' && Date.parse(booking.createdAt) < at.getTime() - BOOKING_HOLD_MS) {
          if (await cancelPendingForExpiry(booking, at)) cancelledCount += 1;
        }
      }
      return cancelledCount;
    },
  };
}

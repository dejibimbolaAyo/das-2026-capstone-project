// Build 4 + Build 5: the booking use cases.
// Uses atomic reserveSeats / releaseSeats to prevent overselling.

import { newId, referenceCode } from '../domain/ids.js';
import { DomainError } from '../domain/errors.js';
import { requireText, requireQuantity } from '../domain/validation.js';
import { MAX_TICKETS_PER_BOOKING } from '../domain/inventory.js';
import { assertTransition } from '../domain/bookingStateMachine.js';
import crypto from 'node:crypto';
import { calculateRefund } from '../domain/refundPolicy.js';

export function createBookingService({ repo, payments }) {
  async function loadOwnBooking(userId, rawReference) {
    const reference = requireText(rawReference, 'reference').toUpperCase();
    const booking = await repo.getBookingByReference(reference);
    if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
    if (booking.userId !== userId) {
      throw new DomainError('FORBIDDEN', 'This booking belongs to someone else');
    }
    return booking;
  }

  const OFFER_TTL_MS = 15 * 60 * 1000;
  async function offerNextWaitlist(tierId, now = new Date()) {
    const entries = await repo.listWaitlistByTier(tierId);
    const next = entries.find((w) => w.status === 'waiting');
    if (!next) return null;
    const offerExpiresAt = new Date(new Date(now).getTime() + OFFER_TTL_MS).toISOString();
    return repo.updateWaitlistEntry(next.id, { status: 'offered', offerExpiresAt });
  }

  async function refund(userId, reference, { now = new Date() } = {}) {
    const booking = await loadOwnBooking(userId, reference);
    if (booking.status !== 'paid') {
      throw new DomainError('INVALID_TRANSITION', `Only paid bookings can be refunded (current: ${booking.status})`);
    }
    const tier = await repo.getTier(booking.tierId);
    const event = await repo.getEvent(tier.eventId);
    const policy = calculateRefund({
      amountCents: booking.amountCents,
      eventStartsAt: event.startsAt,
      now,
    });

    let refundResult = null;
    const nextStatus = policy.refundCents > 0 ? 'refunded' : 'cancelled';
    assertTransition(booking.status, nextStatus);

    if (policy.refundCents > 0) {
      refundResult = await payments.refund({
        amountCents: policy.refundCents,
        reference: booking.reference,
        chargeId: booking.paymentId,
      });
    }

    const updated = await repo.updateBooking(booking.reference, { status: nextStatus });
    await repo.releaseSeats(booking.tierId, booking.quantity);
    await offerNextWaitlist(booking.tierId, now);

    return {
      ...updated,
      refund: {
        percent: policy.percent,
        refundCents: policy.refundCents,
        reason: policy.reason,
        refundId: refundResult?.refundId ?? null,
      },
    };
  }

  async function joinWaitlist(userId, tierId) {
    const tier = await repo.getTier(tierId);
    if (!tier) throw new DomainError('NOT_FOUND', `Tier ${tierId} not found`);
    if (tier.sold < tier.capacity) {
      throw new DomainError('NOT_SOLD_OUT', 'Seats are still available; book directly instead of joining the waitlist');
    }
    const existing = await repo.listWaitlistByTier(tierId);
    if (existing.some((w) => w.userId === userId && (w.status === 'waiting' || w.status === 'offered'))) {
      throw new DomainError('CONFLICT', 'You are already on the waitlist for this tier');
    }
    return repo.addWaitlistEntry({
      id: `wl_${crypto.randomUUID().slice(0, 8)}`,
      tierId,
      userId,
      status: 'waiting',
      createdAt: new Date().toISOString(),
    });
  }

  async function listMyWaitlist(userId) {
    return repo.listWaitlistByUser(userId);
  }

  async function claimWaitlist(userId, entryId, { now = new Date() } = {}) {
    const entry = await repo.getWaitlistEntry(entryId);
    if (!entry) throw new DomainError('NOT_FOUND', 'Waitlist entry not found');
    if (entry.userId !== userId) throw new DomainError('FORBIDDEN', 'This waitlist offer belongs to another user');
    if (entry.status !== 'offered') {
      throw new DomainError('INVALID_STATE', `Waitlist entry is not currently offered (status: ${entry.status})`);
    }
    if (new Date(entry.offerExpiresAt).getTime() <= new Date(now).getTime()) {
      await repo.updateWaitlistEntry(entry.id, { status: 'expired' });
      await offerNextWaitlist(entry.tierId, now);
      throw new DomainError('INVALID_STATE', 'Waitlist offer has expired');
    }

    const booking = await book(userId, { tierId: entry.tierId, quantity: 1 });
    const claimed = await repo.updateWaitlistEntry(entry.id, { status: 'claimed' });
    return { entry: claimed, booking };
  }

  async function expireStale({ now = new Date(), pendingTtlMinutes = 15 } = {}) {
    const nowMs = new Date(now).getTime();
    const ttlMs = pendingTtlMinutes * 60 * 1000;
    let expiredBookings = 0;
    let expiredOffers = 0;

    const allBookings = await repo.listAllBookings();
    for (const b of allBookings) {
      if (b.status === 'pending' && nowMs - new Date(b.createdAt).getTime() >= ttlMs) {
        await repo.updateBooking(b.reference, { status: 'cancelled' });
        await repo.releaseSeats(b.tierId, b.quantity);
        await offerNextWaitlist(b.tierId, now);
        expiredBookings += 1;
      }
    }

    const allWaitlist = await repo.listAllWaitlist();
    for (const w of allWaitlist) {
      if (w.status === 'offered' && w.offerExpiresAt && new Date(w.offerExpiresAt).getTime() <= nowMs) {
        await repo.updateWaitlistEntry(w.id, { status: 'expired' });
        await offerNextWaitlist(w.tierId, now);
        expiredOffers += 1;
      }
    }

    return { expiredBookings, expiredOffers };
  }
  

  async function book(userId, input) {
    const tierId = requireText(input.tierId, 'tierId');
    const quantity = requireQuantity(input.quantity, MAX_TICKETS_PER_BOOKING);

    const tier = await repo.getTier(tierId);
    if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
    const event = await repo.getEvent(tier.eventId);
    if (event.status !== 'published') {
      throw new DomainError('INVALID_STATE', 'This event is not open for booking');
    }

    const reserved = await repo.reserveSeats(tierId, quantity);
    if (!reserved) {
      const latest = await repo.getTier(tierId);
      const left = latest.capacity - latest.sold;
      const message = left === 0 ? `${latest.name} is sold out` : `Only ${left} ticket(s) left in ${latest.name}`;
      throw new DomainError('SOLD_OUT', message);
    }

    try {
      let reference;
      do {
        reference = referenceCode();
      } while (await repo.getBookingByReference(reference));

      return await repo.insertBooking({
        id: newId(),
        reference,
        userId,
        tierId,
        quantity,
        amountCents: tier.priceCents * quantity,
        status: 'pending',
        createdAt: new Date().toISOString(),
      });
    } catch (error) {
      await repo.releaseSeats(tierId, quantity);
      throw error;
    }
  }

  async function getBooking(userId, reference) {
    return loadOwnBooking(userId, reference);
  }
  async function listMyBookings(userId) {
      return repo.listBookingsByUser(userId);
    }

  async function pay(userId, reference, input) {
    const booking = await loadOwnBooking(userId, reference);
    assertTransition(booking.status, 'paid');

    const result = await payments.charge({
      amountCents: booking.amountCents,
      reference: booking.reference,
      token: input.paymentToken,
    });
    if (!result.approved) {
      throw new DomainError('PAYMENT_DECLINED', 'The card was declined');
    }
    return repo.updateBooking(booking.reference, { status: 'paid', paidAt: new Date().toISOString() });
  }

  async function cancel(userId, reference) {
    const booking = await loadOwnBooking(userId, reference);
    if (booking.status === 'paid') {
      throw new DomainError('INVALID_STATE', 'A paid booking cannot be cancelled yet; refunds arrive later');
    }
    assertTransition(booking.status, 'cancelled');

    await repo.releaseSeats(booking.tierId, booking.quantity);
    await offerNextWaitlist(booking.tierId);
    return repo.updateBooking(booking.reference, { status: 'cancelled' });
  }

  return {
  book,
  getBooking,
  listMyBookings,
  pay,
  cancel,
  refund,
  joinWaitlist,
  listMyWaitlist,
  claimWaitlist,
  expireStale,
};
}


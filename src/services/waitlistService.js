import { DomainError } from '../domain/errors.js';
import { newId, referenceCode } from '../domain/ids.js';
import { requireActor } from './eventService.js';
import { requireQuantity } from '../domain/validation.js';
import { HOLD_MS } from './bookingService.js';

export function createWaitlistService({ repository, now = () => new Date(), offerMs = 15 * 60 * 1000 }) {
  const current = () => {
    const value = now instanceof Date ? now : now();
    return value instanceof Date ? value : new Date(value);
  };

  async function uniqueReference() {
    let reference;
    do {
      reference = referenceCode();
    } while (await repository.findBookingByReference(reference));
    return reference;
  }

  return {
    async join(actorId, input) {
      const userId = requireActor(actorId);
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new DomainError('VALIDATION', 'Request body must be a JSON object');
      }
      requireQuantity(input.quantity ?? 1);
      const tier = await repository.findTier(input.tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      if (tier.capacity - tier.sold >= 1) throw new DomainError('NOT_SOLD_OUT', 'Seats are available; book them instead');
      if (await repository.findWaitlistEntry(tier.id, userId)) {
        throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on this waitlist');
      }
      return repository.insertWaitlistEntry({
        id: newId(),
        tierId: tier.id,
        userId,
        quantity: input.quantity ?? 1,
        createdAt: current().toISOString(),
      });
    },

    async accept(actorId, offerId) {
      const userId = requireActor(actorId);
      const offer = await repository.findWaitlistOffer(offerId);
      if (!offer) throw new DomainError('NOT_FOUND', 'Waitlist offer not found');
      if (offer.userId !== userId) throw new DomainError('FORBIDDEN', 'This waitlist offer belongs to someone else');
      if (new Date(offer.expiresAt).getTime() <= current().getTime()) {
        throw new DomainError('OFFER_EXPIRED', 'The waitlist offer has expired');
      }
      if (offer.status !== 'offered') {
        throw new DomainError('OFFER_EXPIRED', 'The waitlist offer is no longer active');
      }

      const tier = await repository.findTier(offer.tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      const event = await repository.findEvent(tier.eventId);
      const bookingTime = current();
      const booking = {
        id: newId(),
        reference: await uniqueReference(),
        userId,
        eventId: tier.eventId,
        tierId: tier.id,
        quantity: offer.quantity,
        amountCents: tier.priceCents * offer.quantity,
        status: 'pending',
        createdAt: bookingTime.toISOString(),
        holdUntil: new Date(bookingTime.getTime() + HOLD_MS).toISOString(),
      };
      await repository.insertBooking(booking);
      await repository.updateWaitlistOffer({ ...offer, status: 'accepted', expiresAt: offer.expiresAt });
      return { offer: await repository.findWaitlistOffer(offerId), booking };
    },

    async listMine(actorId) {
      const userId = requireActor(actorId);
      const all = [];
      const events = await repository.listEvents();
      for (const event of events) {
        const tiers = await repository.listTiersForEvent(event.id);
        for (const tier of tiers) {
          const entries = await repository.listWaitlistEntries(tier.id);
          all.push(...entries.filter((entry) => entry.userId === userId).map((entry) => ({ ...entry, event })));
          const offers = await repository.listWaitlistOffers(tier.id);
          all.push(...offers.filter((offer) => offer.userId === userId).map((offer) => ({ offer: true, ...offer, event })));
        }
      }
      return all;
    },
  };
}

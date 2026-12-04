import { DomainError } from '../domain/errors.js';
import { newId, referenceCode } from '../domain/ids.js';
import { requireQuantity, requireText } from '../domain/validation.js';
import { requireActor } from './eventService.js';

function publicBooking(booking) {
  const { id, userId, chargeId, ...visible } = booking;
  return visible;
}

export function createWaitlistService({
  repository,
  seatService,
  now = () => new Date(),
}) {
  return {
    async join(actorId, input) {
      const userId = requireActor(actorId);

      if (!input || typeof input !== 'object' || Array.isArray(input)) {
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

      if (tier.capacity - tier.sold >= quantity) {
        throw new DomainError('NOT_SOLD_OUT', 'There are still enough tickets available');
      }

      const existing = await repository.findActiveWaitlistEntry(tierId, userId);
      if (existing) {
        throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on this waitlist');
      }

      const entry = {
        id: newId(),
        tierId,
        userId,
        quantity,
        status: 'waiting',
        createdAt: now().toISOString(),
      };

      const created = await repository.insertWaitlistEntry(entry);

      if (!created) {
        throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on this waitlist');
      }

      return created;
    },

    async listMine(actorId) {
      const userId = requireActor(actorId);
      const [entries, offers] = await Promise.all([
        repository.listWaitlistEntriesForUser(userId),
        repository.listWaitlistOffersForUser(userId),
      ]);

      return { entries, offers };
    },

    async accept(actorId, offerId) {
      const userId = requireActor(actorId);
      requireText(offerId, 'offerId');

      const offer = await repository.findWaitlistOfferById(offerId);

      if (!offer || offer.userId !== userId) {
        throw new DomainError('NOT_FOUND', 'Waitlist offer not found');
      }

      if (offer.status !== 'active') {
        throw new DomainError('OFFER_EXPIRED', 'This waitlist offer is no longer active');
      }

      const tier = await repository.findTier(offer.tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');

      const event = await repository.findEvent(tier.eventId);
      if (!event || event.status !== 'published') {
        throw new DomainError('INVALID_STATE', 'This event is not open for booking');
      }

      const currentTime = now();
      const booking = {
        id: newId(),
        reference: referenceCode(),
        userId,
        eventId: event.id,
        tierId: tier.id,
        quantity: offer.quantity,
        amountCents: tier.priceCents * offer.quantity,
        status: 'pending',
        createdAt: currentTime.toISOString(),
      };

      const result = await repository.acceptWaitlistOffer(
        offerId,
        userId,
        booking,
        currentTime,
      );

      if (result?.expired) {
        await seatService.offerNext(result.tierId);
        throw new DomainError('OFFER_EXPIRED', 'This waitlist offer has expired');
      }

      if (!result) {
        throw new DomainError('OFFER_EXPIRED', 'This waitlist offer is no longer available');
      }

      return publicBooking(result);
    },
  };
}

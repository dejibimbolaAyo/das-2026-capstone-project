// Build 10: join the line for a sold-out tier, see your offers, accept one.
// Making the offers (and holding the seats) is seatService's job.

import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { hasStarted, requireQuantity, requireText } from '../domain/validation.js';
import { requireActor } from './eventService.js';

const isUniqueError = (error) => /UNIQUE constraint failed/.test(String(error?.message));

export function createWaitlistService({ repository, seatService, bookingService, now = () => new Date() }) {
  return {
    async join(actorId, tierId, input) {
      const userId = requireActor(actorId);
      const quantity = requireQuantity(input?.quantity ?? 1);
      requireText(tierId, 'tierId');

      const tier = await repository.findTier(tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      const event = await repository.findEvent(tier.eventId);
      if (!event || event.status !== 'published') {
        throw new DomainError('INVALID_STATE', 'This event is not open for booking');
      }
      if (hasStarted(event, now())) throw new DomainError('EVENT_STARTED', 'This event has already started');
      // The waitlist is only for tiers with too few seats for this request.
      if (tier.capacity - tier.sold >= quantity) {
        throw new DomainError('NOT_SOLD_OUT', 'There are seats left. Book them instead of waiting.');
      }
      if (await repository.findActiveWaitlistEntry(tierId, userId)) {
        throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on the waitlist for this tier');
      }

      const entry = { id: newId(), tierId, userId, quantity, status: 'waiting', createdAt: now().toISOString() };
      try {
        await repository.insertWaitlistEntry(entry);
      } catch (error) {
        // Two quick clicks: the database rule caught the second one.
        if (isUniqueError(error)) throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on the waitlist for this tier');
        throw error;
      }
      return this.describe(entry);
    },

    // The caller's own entries, with the event and tier named, and their place in line.
    async listMine(actorId) {
      const entries = await repository.listWaitlistForUser(requireActor(actorId));
      return Promise.all(entries.map((entry) => this.describe(entry)));
    },

    async describe(entry) {
      const tier = await repository.findTier(entry.tierId);
      const event = tier && (await repository.findEvent(tier.eventId));
      let position = null;
      if (entry.status === 'waiting') {
        const line = await repository.listWaitingForTier(entry.tierId);
        position = line.findIndex((e) => e.id === entry.id) + 1;
      }
      return {
        ...entry,
        position,
        tierName: tier?.name,
        event: event && { id: event.id, title: event.title, city: event.city, startsAt: event.startsAt },
      };
    },

    // Take an offer. The seats are already held, so this only has to turn the
    // offer into a pending booking, which the person then pays like any other.
    async accept(actorId, entryId) {
      const userId = requireActor(actorId);
      const entry = await repository.findWaitlistEntry(entryId);
      if (!entry) throw new DomainError('NOT_FOUND', 'Waitlist entry not found');
      if (entry.userId !== userId) throw new DomainError('FORBIDDEN', 'This is not your waitlist entry');
      if (entry.status === 'expired') throw new DomainError('OFFER_EXPIRED', 'This offer has expired');
      if (entry.status !== 'offered') throw new DomainError('INVALID_STATE', 'There is no open offer to accept');

      if (now().toISOString() > entry.offerExpiresAt) {
        // Late. Hand the seats to the next person now, then say no.
        await seatService.expireOffer(entry);
        throw new DomainError('OFFER_EXPIRED', 'This offer has expired');
      }

      const won = await repository.transitionWaitlistEntry(entry.id, 'offered', {
        status: 'accepted',
        offeredAt: entry.offeredAt,
        offerExpiresAt: entry.offerExpiresAt,
      });
      if (!won) throw new DomainError('INVALID_STATE', 'There is no open offer to accept');

      try {
        return await bookingService.createBookingForHeldSeats(userId, entry.tierId, entry.quantity);
      } catch (error) {
        await seatService.freeSeats(entry.tierId, entry.quantity);
        throw error;
      }
    },
  };
}

// The waitlist: join the line for a sold-out tier, accept an offer of freed
// seats, and pass an offer on when its time runs out.
//
// Accepting an offer does not charge anyone. The seats are already held, so it
// creates an ordinary unpaid booking and the attendee pays for it as usual.

import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { requireQuantity, requireText, seatsLeft } from '../domain/validation.js';
import { systemClock } from '../lib/clock.js';
import { requireActor, resolvePage } from './eventService.js';

function toPublicEntry(entry) {
  const { userId, ...visible } = entry;
  return visible;
}

export function createWaitlistService({ repository, bookingService, seatService, clock = systemClock }) {
  async function getOwnEntry(userId, entryId) {
    const entry = await repository.findWaitlistEntry(entryId);
    if (!entry) throw new DomainError('NOT_FOUND', 'Waitlist entry not found');
    if (entry.userId !== userId) {
      throw new DomainError('FORBIDDEN', 'Only the person on the waitlist can do that');
    }
    return entry;
  }

  function withTierAndEvent(entries) {
    return Promise.all(
      entries.map(async (entry) => {
        const tier = await repository.findTier(entry.tierId);
        const event = tier && (await repository.findEvent(tier.eventId));
        return {
          ...toPublicEntry(entry),
          tierName: tier?.name,
          event: event && { title: event.title, city: event.city, venue: event.venue, startsAt: event.startsAt },
        };
      }),
    );
  }

  return {
    async join(actorId, input) {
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
      if (quantity > tier.capacity) {
        throw new DomainError('VALIDATION', `${tier.name} has only ${tier.capacity} seats in total`);
      }
      if (seatsLeft(tier) >= quantity) {
        throw new DomainError('NOT_SOLD_OUT', 'Seats are available, so book them instead');
      }

      const entry = await repository.insertWaitlistEntry({
        id: newId(),
        tierId,
        userId,
        quantity,
        status: 'waiting',
        createdAt: clock.now().toISOString(),
      });
      if (!entry) throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on the waitlist for this tier');

      // A seat may have been freed between the check above and joining the line.
      await seatService.offerFreedSeats(tierId);
      return toPublicEntry(await repository.findWaitlistEntry(entry.id));
    },

    async listMine(actorId) {
      return withTierAndEvent(await repository.listWaitlistForUser(requireActor(actorId)));
    },

    // The same list, one page at a time. total is every entry the caller has.
    async listMinePage(actorId, paging) {
      const userId = requireActor(actorId);
      const page = resolvePage(paging);
      const [entries, total] = await Promise.all([
        repository.listWaitlistForUserPage(userId, page),
        repository.countWaitlistForUser(userId),
      ]);
      return { entries: await withTierAndEvent(entries), total, ...page };
    },

    async accept(actorId, entryId) {
      const entry = await getOwnEntry(requireActor(actorId), entryId);
      const offerOver =
        entry.status === 'expired' || (entry.status === 'offered' && clock.now() >= new Date(entry.offerExpiresAt));
      if (offerOver) throw new DomainError('OFFER_EXPIRED', 'This offer has expired');
      if (entry.status !== 'offered') {
        throw new DomainError('INVALID_STATE', 'There is no open offer for this waitlist entry');
      }

      const accepted = await repository.transitionWaitlistEntry('offered', { ...entry, status: 'accepted' });
      if (!accepted) throw new DomainError('INVALID_STATE', 'This offer was changed by another request. Try again.');

      try {
        return await bookingService.bookHeldSeats(entry.userId, entry.tierId, entry.quantity);
      } catch (error) {
        // The booking was not saved, so the offer is still open.
        await repository.transitionWaitlistEntry('accepted', entry);
        throw error;
      }
    },

    // Offers nobody accepted in time: the seats go back and the next person in
    // line is offered them.
    async expireOverdueOffers() {
      let expired = 0;
      for (const entry of await repository.listOffersExpiringAtOrBefore(clock.now().toISOString())) {
        const lapsed = await repository.transitionWaitlistEntry('offered', { ...entry, status: 'expired' });
        if (!lapsed) continue;
        await seatService.release(entry.tierId, entry.quantity);
        expired += 1;
      }
      return expired;
    },
  };
}

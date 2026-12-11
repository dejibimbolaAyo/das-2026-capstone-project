import { DomainError } from '../domain/errors.js';
import { newId, referenceCode } from '../domain/ids.js';
import { requireActor } from './eventService.js';

export const WAITLIST_OFFER_SECONDS = 15 * 60;

export function createWaitlistService({ repository, now = () => new Date(), offerSeconds = WAITLIST_OFFER_SECONDS }) {
  async function offerNext(tierId) {
    const tier = await repository.findTier(tierId);
    if (!tier || tier.capacity - tier.sold <= 0) return null;

    const entries = await repository.listWaitlistEntries(tierId);
    if (entries.length === 0) return null;
    const next = entries[0];

    if (!(await repository.reserveSeats(tierId, 1))) return null;
    const offerExpiresAt = new Date(now().getTime() + offerSeconds * 1000).toISOString();
    if (!(await repository.offerWaitlistEntry(next.id, offerExpiresAt))) {
      await repository.releaseSeats(tierId, 1);
      return null;
    }
    return { ...next, status: 'offered', offerExpiresAt };
  }

  async function expireOffers() {
    const expired = await repository.listExpiredWaitlistOffers(now().toISOString());
    for (const entry of expired) {
      await repository.releaseSeats(entry.tierId, 1);
      await repository.updateWaitlistEntry({ ...entry, status: 'expired', offerExpiresAt: null });
      await offerNext(entry.tierId);
    }
  }

  return {
    offerNext,
    expireOffers,

    async join(actorId, tierId) {
      requireActor(actorId);
      if (!tierId) throw new DomainError('VALIDATION', 'tierId is required');
      const tier = await repository.findTier(tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      if (tier.sold < tier.capacity) throw new DomainError('NOT_SOLD_OUT', 'This tier still has seats available');

      const existing = await repository.findWaitlistEntry(tierId, actorId);
      if (existing && existing.status !== 'expired') {
        throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on this waitlist');
      }

      const event = await repository.findEvent(tier.eventId);
      if (existing?.status === 'expired') {
        return repository.updateWaitlistEntry({
          ...existing,
          status: 'waiting',
          joinedAt: now().toISOString(),
          offerExpiresAt: null,
        });
      }
      const entry = await repository.insertWaitlistEntry({
        id: newId(),
        tierId,
        eventId: event.id,
        userId: actorId,
        status: 'waiting',
        joinedAt: now().toISOString(),
      });
      return entry;
    },

    async listMine(actorId) {
      return repository.listWaitlistForUser(requireActor(actorId));
    },

    async accept(actorId, entryId) {
      requireActor(actorId);
      const entry = await repository.findWaitlistEntryById(entryId);
      if (!entry) throw new DomainError('NOT_FOUND', 'Waitlist offer not found');
      if (entry.userId !== actorId) throw new DomainError('FORBIDDEN', 'This offer belongs to another attendee');
      if (entry.status !== 'offered') throw new DomainError('OFFER_EXPIRED', 'This waitlist offer is no longer available');
      if (new Date(entry.offerExpiresAt).getTime() <= now().getTime()) {
        await repository.releaseSeats(entry.tierId, 1);
        await repository.updateWaitlistEntry({ ...entry, status: 'expired', offerExpiresAt: null });
        await offerNext(entry.tierId);
        throw new DomainError('OFFER_EXPIRED', 'This waitlist offer has expired');
      }

      const tier = await repository.findTier(entry.tierId);
      let reference;
      do {
        reference = referenceCode();
      } while (await repository.findBookingByReference(reference));

      const booking = await repository.insertBooking({
        id: newId(),
        reference,
        userId: actorId,
        eventId: entry.eventId,
        tierId: entry.tierId,
        quantity: 1,
        amountCents: tier.priceCents,
        status: 'pending',
        createdAt: now().toISOString(),
      });
      await repository.updateWaitlistEntry({ ...entry, status: 'accepted', offerExpiresAt: null });
      const { id, userId, chargeId, ...visible } = booking;
      return { ...visible, holdUntil: new Date(now().getTime() + 10 * 60 * 1000).toISOString() };
    },
  };
}

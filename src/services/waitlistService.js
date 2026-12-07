import { DomainError } from '../domain/errors.js';
import { newId, referenceCode } from '../domain/ids.js';
import { requireActor } from './eventService.js';
import { requireQuantity, requireText } from '../domain/validation.js';

const DEFAULT_OFFER_MS = 15 * 60 * 1000;
const DEFAULT_HOLD_MS = 10 * 60 * 1000;

export function createWaitlistService({
  repository,
  now = () => new Date(),
  offerMs = DEFAULT_OFFER_MS,
  holdMs = DEFAULT_HOLD_MS,
}) {
  const nowDate = () => new Date(now());
  const isoNow = () => nowDate().toISOString();

  async function offerNext(tierId) {
    const tier = await repository.findTier(tierId);
    if (!tier) return null;
    const queue = await repository.listWaitlistForTier(tierId);
    const first = queue[0];
    if (!first) return null;

    // FIFO is strict: do not skip someone who requested more seats than are free.
    if (tier.capacity - tier.sold < first.quantity) return null;
    if (!(await repository.reserveSeats(tierId, first.quantity))) return null;

    const offeredAt = nowDate();
    const offered = {
      ...first,
      status: 'offered',
      offerExpiresAt: new Date(offeredAt.getTime() + offerMs).toISOString(),
    };
    const updated = await repository.updateWaitlistEntry(offered, 'waiting');
    if (!updated) {
      await repository.releaseSeats(tierId, first.quantity);
      return offerNext(tierId);
    }
    return {
      id: updated.id,
      tierId: updated.tierId,
      quantity: updated.quantity,
      status: updated.status,
      offerExpiresAt: updated.offerExpiresAt,
    };
  }

  return {
    async join(actorId, input) {
      const userId = requireActor(actorId);
      if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw new DomainError('VALIDATION', 'Request body must be a JSON object');
      }
      const tierId = requireText(input.tierId, 'tierId');
      const quantity = requireQuantity(input.quantity);
      const tier = await repository.findTier(tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      if (tier.sold < tier.capacity) {
        throw new DomainError('NOT_SOLD_OUT', 'Seats are available, so book them instead');
      }
      if (await repository.findActiveWaitlistEntry(tierId, userId)) {
        throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on this waitlist');
      }
      const entry = await repository.insertWaitlistEntry({
        id: newId(),
        tierId,
        userId,
        quantity,
        status: 'waiting',
        createdAt: isoNow(),
      });
      const queue = await repository.listWaitlistForTier(tierId);
      return { id: entry.id, tierId, quantity, status: entry.status, position: queue.length };
    },

    async listMine(actorId) {
      return repository.listWaitlistForUser(requireActor(actorId));
    },

    async accept(actorId, id) {
      const userId = requireActor(actorId);
      const entry = await repository.findWaitlistEntry(String(id));
      if (!entry) throw new DomainError('NOT_FOUND', 'Waitlist offer not found');
      if (entry.userId !== userId) throw new DomainError('FORBIDDEN', 'This waitlist offer belongs to another attendee');
      if (entry.status !== 'offered') {
        throw new DomainError(entry.status === 'expired' ? 'OFFER_EXPIRED' : 'INVALID_STATE', 'This waitlist offer is no longer available');
      }

      const nowValue = nowDate();
      if (nowValue.getTime() >= new Date(entry.offerExpiresAt).getTime()) {
        const expired = await repository.updateWaitlistEntry({ ...entry, status: 'expired' }, 'offered');
        if (expired) {
          await repository.releaseSeats(entry.tierId, entry.quantity);
          await offerNext(entry.tierId);
        }
        throw new DomainError('OFFER_EXPIRED', 'This waitlist offer has expired');
      }

      const accepted = await repository.updateWaitlistEntry({ ...entry, status: 'accepted' }, 'offered');
      if (!accepted) throw new DomainError('OFFER_EXPIRED', 'This waitlist offer is no longer available');

      const tier = await repository.findTier(entry.tierId);
      let reference;
      do { reference = referenceCode(); } while (await repository.findBookingByReference(reference));
      const booking = {
        id: newId(),
        reference,
        userId,
        eventId: tier.eventId,
        tierId: tier.id,
        quantity: entry.quantity,
        amountCents: tier.priceCents * entry.quantity,
        status: 'pending',
        createdAt: nowValue.toISOString(),
        holdUntil: new Date(nowValue.getTime() + holdMs).toISOString(),
      };
      try {
        const saved = await repository.insertBooking(booking);
        await repository.updateWaitlistEntry({ ...accepted, bookingReference: saved.reference }, 'accepted');
        const publicBooking = { ...saved };
        delete publicBooking.id;
        delete publicBooking.userId;
        delete publicBooking.chargeId;
        return publicBooking;
      } catch (error) {
        await repository.releaseSeats(entry.tierId, entry.quantity);
        await offerNext(entry.tierId);
        throw error;
      }
    },

    async offerNext(tierId) {
      return offerNext(tierId);
    },

    async expireOffers() {
      const current = isoNow();
      const expired = await repository.listExpiredWaitlistOffers(current);
      let count = 0;
      for (const entry of expired) {
        const updated = await repository.updateWaitlistEntry({ ...entry, status: 'expired' }, 'offered');
        if (!updated) continue;
        await repository.releaseSeats(entry.tierId, entry.quantity);
        await offerNext(entry.tierId);
        count += 1;
      }
      return count;
    },
  };
}

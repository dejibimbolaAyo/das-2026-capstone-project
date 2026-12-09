import { newId } from '../domain/ids.js';
import { DomainError } from '../domain/errors.js';

export const OFFER_MS = 15 * 60 * 1000;

export async function offerNextWaitlistSeat({ repository, tierId, quantity = 1, now = () => new Date(), offerMs = OFFER_MS }) {
  const tier = await repository.findTier(tierId);
  if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');

  const offered = (await repository.listWaitlistOffers(tierId, 'offered')) ?? [];
  const currentTime = now instanceof Date ? now : now();
  const current = currentTime instanceof Date ? currentTime : new Date(currentTime);
  const active = offered.find((offer) => new Date(offer.expiresAt).getTime() > current.getTime());
  if (active) return active;

  const entries = await repository.listWaitlistEntries(tierId);
  if (!entries.length) return undefined;

  const entry = entries[0];
  quantity = entry.quantity;
  if (!(await repository.reserveSeats(tierId, quantity))) return undefined;
  const expiresAt = new Date(current.getTime() + offerMs);
  await repository.removeWaitlistEntry(tierId, entry.userId);
  return repository.insertWaitlistOffer({
    id: newId(),
    tierId,
    userId: entry.userId,
    quantity: entry.quantity,
    status: 'offered',
    offeredAt: current.toISOString(),
    expiresAt: expiresAt.toISOString(),
  });
}

export async function expireWaitlistOffers({ repository, tierId, now = () => new Date(), offerMs = OFFER_MS }) {
  if (tierId) {
    await expireOffersForTier(repository, tierId, now, offerMs);
  } else {
    const tiers = await repository.listEvents?.() ? await repository.listEvents() : [];
    void tiers;
  }
}

async function expireOffersForTier(repository, tierId, now, offerMs) {
  const currentTime = now instanceof Date ? now : now();
  const current = currentTime instanceof Date ? currentTime : new Date(currentTime);
  const offers = (await repository.listWaitlistOffers(tierId, 'offered')) ?? [];
  for (const offer of offers) {
    if (new Date(offer.expiresAt).getTime() > current.getTime()) continue;
    await repository.releaseSeats(tierId, offer.quantity);
    await repository.updateWaitlistOffer({ ...offer, status: 'expired', expiresAt: offer.expiresAt });
    await offerNextWaitlistSeat({ repository, tierId, quantity: offer.quantity, now: current, offerMs });
  }
}

export async function expireWaitlistOffersForAllTiers({ repository, now = () => new Date(), offerMs = OFFER_MS }) {
  const tiers = new Map();
  const events = await repository.listEvents();
  await Promise.all(events.map(async (event) => {
    const eventTiers = await repository.listTiersForEvent(event.id);
    eventTiers.forEach((tier) => tiers.set(tier.id, tier));
  }));
  for (const tierId of tiers.keys()) await expireOffersForTier(repository, tierId, now, offerMs);
}

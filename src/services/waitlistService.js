
import { newId, referenceCode } from '../domain/ids.js';
import { DomainError } from '../domain/errors.js';
import { systemClock } from '../lib/clock.js';
import { BOOKING_HOLD_MS } from '../config.js';

const OFFER_DURATION_MS = 15 * 60 * 1000;
const MAX_TICKETS_PER_BOOKING = 10;

export async function joinWaitlist(
  repository,
  tierId,
  userId,
  quantity,
  clock = systemClock
) {
  if (
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > MAX_TICKETS_PER_BOOKING
  ) {
    throw new DomainError('VALIDATION', 'Quantity must be between 1 and 10');
  }

  const tier = await repository.getTierById(tierId);

  if (!tier) {
    throw new DomainError('NOT_FOUND', 'Ticket tier not found');
  }

  if (tier.capacity - tier.sold >= quantity) {
    throw new DomainError('NOT_SOLD_OUT', 'There are enough tickets available');
  }

  const existing = await repository.listWaitlistEntriesByTierId(tierId);

  if (
    existing.some(entry =>
      entry.userId === userId &&
      ['waiting', 'offered'].includes(entry.status)
    )
  ) {
    throw new DomainError(
      'ALREADY_ON_WAITLIST',
      'You are already on this waitlist'
    );
  }

  const entry = {
    id: newId(),
    tierId,
    userId,
    quantity,
    status: 'waiting',
    createdAt: clock.now().toISOString(),
    offerExpiresAt: null,
  };

  await repository.createWaitlistEntry(entry);

  const position =
    existing.filter(item => item.status === 'waiting').length + 1;

  return { ...entry, position };
}

export async function offerNextOnWaitlist(
  repository,
  tierId,
  clock = systemClock
) {
  const tier = await repository.getTierById(tierId);

  if (!tier) {
    throw new DomainError('NOT_FOUND', 'Ticket tier not found');
  }

  const entries = await repository.listWaitlistEntriesByTierId(tierId);

  // Only the first waiting person gets considered.
  const next = entries.find(entry => entry.status === 'waiting');

  if (!next || tier.capacity - tier.sold < next.quantity) {
    return null;
  }

  const offeredAt = clock.now();

  const offerExpiresAt = new Date(
    offeredAt.getTime() + OFFER_DURATION_MS
  ).toISOString();

  return repository.offerWaitlistEntryAtomically(
    next.id,
    offerExpiresAt
  );
}

export async function acceptWaitlistOffer(
  repository,
  entryId,
  userId,
  clock = systemClock
) {
  const entry = await repository.getWaitlistEntryById(entryId);

  if (!entry || entry.userId !== userId) {
    throw new DomainError('NOT_FOUND', 'Waitlist offer not found');
  }

  if (entry.status !== 'offered') {
    throw new DomainError(
      'INVALID_STATE',
      'This waitlist entry has no active offer'
    );
  }

  if (new Date(entry.offerExpiresAt).getTime() <= clock.now().getTime()) {
    await repository.expireWaitlistOfferAtomically(entryId);
    await offerNextOnWaitlist(repository, entry.tierId, clock);

    throw new DomainError(
      'OFFER_EXPIRED',
      'This waitlist offer has expired'
    );
  }

  const tier = await repository.getTierById(entry.tierId);

  if (!tier) {
    throw new DomainError('NOT_FOUND', 'Ticket tier not found');
  }

  const event = await repository.getEventById(tier.eventId);

  if (!event || event.status !== 'published') {
    throw new DomainError(
      'INVALID_STATE',
      'This event is no longer available'
    );
  }

  const createdAt = clock.now();

  const booking = {
    id: newId(),
    reference: referenceCode(12),
    tierId: tier.id,
    eventId: event.id,
    userId,
    quantity: entry.quantity,
    amountCents: tier.priceCents * entry.quantity,
    status: 'pending',
    createdAt: createdAt.toISOString(),
    expiresAt: new Date(
      createdAt.getTime() + BOOKING_HOLD_MS
    ).toISOString(),
  };

  try {
    return await repository.acceptWaitlistOfferAtomically(
      entryId,
      booking,
      clock.now().toISOString()
    );
  } catch (error) {
    if (error.message === 'OFFER_EXPIRED') {
      await repository.expireWaitlistOfferAtomically(entryId);
      await offerNextOnWaitlist(repository, entry.tierId, clock);

      throw new DomainError(
        'OFFER_EXPIRED',
        'This waitlist offer has expired'
      );
    }

    throw error;
  }
}

export async function expireWaitlistOffers(
  repository,
  clock = systemClock
) {
  const events = await repository.listEvents();
  let expiredCount = 0;

  for (const event of events) {
    const tiers = await repository.listTiersByEventId(event.id);

    for (const tier of tiers) {
      const entries = await repository.listWaitlistEntriesByTierId(tier.id);

      for (const entry of entries) {
        if (
          entry.status === 'offered' &&
          new Date(entry.offerExpiresAt).getTime() <= clock.now().getTime()
        ) {
          const expired =
            await repository.expireWaitlistOfferAtomically(entry.id);

          if (expired) {
            expiredCount += 1;
            await offerNextOnWaitlist(repository, tier.id, clock);
          }
        }
      }
    }
  }

  return expiredCount;
}

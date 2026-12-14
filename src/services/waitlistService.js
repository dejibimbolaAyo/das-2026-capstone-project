
import { DomainError } from '../domain/errors.js';
import { newId, referenceCode } from '../domain/ids.js';
import { requireQuantity, requireText } from '../domain/validation.js';
import { WAITLIST_OFFER_MS } from '../config.js';
import { requireActor } from './eventService.js';

export function createWaitlistService({
    repository,
    now = () => new Date(),
    offerDurationMs = WAITLIST_OFFER_MS,
}) {
    async function createOffer(entry) {
        const currentTime = now();

        const offer = {
            id: newId(),
            entryId: entry.id,
            tierId: entry.tierId,
            quantity: entry.quantity,
            status: 'offered',
            createdAt: currentTime.toISOString(),
            expiresAt: new Date(
                currentTime.getTime() + offerDurationMs,
            ).toISOString(),
        };

        return repository.createWaitlistOfferAndHoldSeats(entry, offer);
    }

    // Offer available seats to the earliest person in the queue.
    async function offerNext(tierId) {
        const activeOffer =
            await repository.findActiveWaitlistOfferForTier(tierId);

        if (activeOffer) return activeOffer;

        const entries = await repository.listWaitingEntriesForTier(tierId);
        const firstEntry = entries[0];

        if (!firstEntry) return null;

        return createOffer(firstEntry);
    }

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

            const tierId = requireText(input.tierId, 'tierId');
            const quantity = requireQuantity(input.quantity);

            const tier = await repository.findTier(tierId);

            if (!tier) {
                throw new DomainError('NOT_FOUND', 'Ticket tier not found');
            }

            const event = await repository.findEvent(tier.eventId);

            if (!event || event.status !== 'published') {
                throw new DomainError(
                    'INVALID_STATE',
                    'This event is not open for booking',
                );
            }

            const duplicate = await repository.findActiveWaitlistEntry(
                userId,
                tierId,
            );

            if (duplicate) {
                throw new DomainError(
                    'ALREADY_ON_WAITLIST',
                    'You are already waiting for this ticket tier',
                );
            }

            // A waitlist is only for requests that cannot currently be fulfilled.
            if (tier.capacity - tier.sold >= quantity) {
                throw new DomainError(
                    'NOT_SOLD_OUT',
                    'There are enough tickets available to book directly',
                );
            }

            const currentTime = now().toISOString();

            const entry = {
                id: newId(),
                userId,
                tierId,
                quantity,
                status: 'waiting',
                createdAt: currentTime,
                updatedAt: currentTime,
            };

            return repository.insertWaitlistEntry(entry);
        },

        async listMine(actorId) {
            const userId = requireActor(actorId);
            const offers = await repository.listWaitlistOffersForUser(userId);

            return offers;
        },

        async accept(actorId, offerId) {
            const userId = requireActor(actorId);
            const offer = await repository.findWaitlistOffer(offerId);

            if (!offer) {
                throw new DomainError('NOT_FOUND', 'Waitlist offer not found');
            }

            const entry = await repository.findWaitlistEntry(offer.entryId);

            if (!entry || entry.userId !== userId) {
                throw new DomainError(
                    'FORBIDDEN',
                    'This waitlist offer does not belong to you',
                );
            }

            const currentTime = now();
            const currentTimeIso = currentTime.toISOString();

            if (
                offer.status !== 'offered' ||
                new Date(offer.expiresAt).getTime() <= currentTime.getTime()
            ) {
                if (offer.status === 'offered') {
                    const expired =
                        await repository.expireWaitlistOfferAndReleaseSeats(
                            offer.id,
                            currentTimeIso,
                        );

                    if (expired) {
                        await offerNext(offer.tierId);
                    }
                }

                throw new DomainError(
                    'OFFER_EXPIRED',
                    'This waitlist offer has expired',
                );
            }

            const tier = await repository.findTier(offer.tierId);

            if (!tier) {
                throw new DomainError('NOT_FOUND', 'Ticket tier not found');
            }

            const event = await repository.findEvent(tier.eventId);

            if (!event || event.status !== 'published') {
                throw new DomainError(
                    'INVALID_STATE',
                    'This event is not open for booking',
                );
            }

            const booking = {
                id: newId(),
                reference: await uniqueReference(),
                userId,
                eventId: event.id,
                tierId: tier.id,
                quantity: offer.quantity,
                amountCents: tier.priceCents * offer.quantity,
                status: 'pending',
                createdAt: currentTimeIso,
            };

            const result =
                await repository.acceptWaitlistOfferAndCreateBooking(
                    offer.id,
                    userId,
                    booking,
                    currentTimeIso,
                );

            if (!result) {
                throw new DomainError(
                    'OFFER_EXPIRED',
                    'This waitlist offer is no longer available',
                );
            }

            return result;
        },

        async offerNext(tierId) {
            return offerNext(tierId);
        },
    };
}

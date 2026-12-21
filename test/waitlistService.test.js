
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { createMemoryRepository } from '../src/repositories/memory.js';
import { createEventService } from '../src/services/eventService.js';
import { createWaitlistService } from '../src/services/waitlistService.js';
import { DomainError } from '../src/domain/errors.js';

async function setup() {
    const repository = createMemoryRepository();

    let currentTime = new Date('2026-11-01T10:00:00.000Z');
    const now = () => new Date(currentTime);

    const events = createEventService({ repository });
    const waitlist = createWaitlistService({
        repository,
        now,
        offerDurationMs: 10 * 60 * 1000,
    });

    const event = await events.createEvent('organizer-1', {
        title: 'Test Concert',
        city: 'Lagos',
        venue: 'Test Arena',
        startsAt: '2026-12-01T18:00:00.000Z',
    });

    const tier = await events.addTier('organizer-1', event.id, {
        name: 'Regular',
        priceCents: 5000,
        capacity: 2,
    });

    await events.publishEvent('organizer-1', event.id);

    return {
        repository,
        events,
        waitlist,
        tier,
        now,
        setNow(value) {
            currentTime = new Date(value);
        },
    };
}

async function fillTier(repository, tier, quantity = 2) {
    const reserved = await repository.reserveSeats(tier.id, quantity);
    assert.equal(reserved, true);
}

describe('waitlist service', () => {
    it('adds an attendee to the waitlist when the requested quantity is sold out', async () => {
        const { repository, waitlist, tier } = await setup();

        await fillTier(repository, tier);

        const entry = await waitlist.join('attendee-1', {
            tierId: tier.id,
            quantity: 1,
        });

        assert.equal(entry.userId, 'attendee-1');
        assert.equal(entry.tierId, tier.id);
        assert.equal(entry.quantity, 1);
        assert.equal(entry.status, 'waiting');

        const savedTier = await repository.findTier(tier.id);
        assert.equal(savedTier.sold, 2);
    });

    it('rejects joining when enough seats are still available', async () => {
        const { waitlist, tier } = await setup();

        await assert.rejects(
            waitlist.join('attendee-1', {
                tierId: tier.id,
                quantity: 1,
            }),
            (error) => error instanceof DomainError && error.code === 'NOT_SOLD_OUT',
        );
    });

    it('rejects a duplicate active waitlist entry', async () => {
        const { repository, waitlist, tier } = await setup();

        await fillTier(repository, tier);

        await waitlist.join('attendee-1', {
            tierId: tier.id,
            quantity: 1,
        });

        await assert.rejects(
            waitlist.join('attendee-1', {
                tierId: tier.id,
                quantity: 1,
            }),
            (error) =>
                error instanceof DomainError &&
                error.code === 'ALREADY_ON_WAITLIST',
        );
    });

    it('rejects an invalid quantity', async () => {
        const { waitlist, tier } = await setup();

        await assert.rejects(
            waitlist.join('attendee-1', {
                tierId: tier.id,
                quantity: 0,
            }),
            (error) => error instanceof DomainError && error.code === 'VALIDATION',
        );
    });

    it('rejects joining an unknown ticket tier', async () => {
        const { waitlist } = await setup();

        await assert.rejects(
            waitlist.join('attendee-1', {
                tierId: 'missing-tier',
                quantity: 1,
            }),
            (error) => error instanceof DomainError && error.code === 'NOT_FOUND',
        );
    });

    it('rejects an attendee who is not logged in', async () => {
        const { waitlist, tier } = await setup();

        await assert.rejects(
            waitlist.join('', {
                tierId: tier.id,
                quantity: 1,
            }),
            (error) =>
                error instanceof DomainError &&
                error.code === 'UNAUTHENTICATED',
        );
    });
    it('offers available seats to the earliest waitlist attendee and holds them', async () => {
        const { repository, waitlist, tier } = await setup();

        await fillTier(repository, tier);

        // Attendee 1 joins first.
        const firstEntry = await waitlist.join('attendee-1', {
            tierId: tier.id,
            quantity: 1,
        });

        // Attendee 2 joins second.
        await waitlist.join('attendee-2', {
            tierId: tier.id,
            quantity: 1,
        });

        // One seat becomes available.
        const released = await repository.releaseSeats(tier.id, 1);
        assert.equal(released, true);

        // The first attendee must receive the offer.
        const offer = await waitlist.offerNext(tier.id);

        assert.ok(offer);
        assert.equal(offer.entryId, firstEntry.id);
        assert.equal(offer.status, 'offered');
        assert.equal(offer.quantity, 1);

        // The offer should expire exactly ten minutes after creation.
        assert.equal(
            offer.expiresAt,
            '2026-11-01T10:10:00.000Z',
        );

        // The offered seat is held, so availability returns to zero.
        const updatedTier = await repository.findTier(tier.id);
        assert.equal(updatedTier.sold, 2);

        // The second attendee remains waiting.
        const secondEntry = await repository.findActiveWaitlistEntry(
            'attendee-2',
            tier.id,
        );

        assert.equal(secondEntry.status, 'waiting');
    });

    it('expires an offer, releases its seats, and refuses to release them twice', async () => {
        const { repository, waitlist, tier, setNow } = await setup();

        await fillTier(repository, tier);

        const entry = await waitlist.join('attendee-1', {
            tierId: tier.id,
            quantity: 1,
        });

        await repository.releaseSeats(tier.id, 1);

        const offer = await waitlist.offerNext(tier.id);

        assert.equal(offer.entryId, entry.id);

        // Move the test clock to the exact expiry time.
        setNow('2026-11-01T10:10:00.000Z');

        const expired = await repository.expireWaitlistOfferAndReleaseSeats(
            offer.id,
            '2026-11-01T10:10:00.000Z',
        );

        assert.equal(expired.status, 'expired');

        const updatedEntry = await repository.findWaitlistEntry(entry.id);
        assert.equal(updatedEntry.status, 'expired');

        const updatedTier = await repository.findTier(tier.id);
        assert.equal(updatedTier.sold, 1);

        // A second expiry attempt must not release the same seat again.
        const secondAttempt =
            await repository.expireWaitlistOfferAndReleaseSeats(
                offer.id,
                '2026-11-01T10:11:00.000Z',
            );

        assert.equal(secondAttempt, null);

        const finalTier = await repository.findTier(tier.id);
        assert.equal(finalTier.sold, 1);
    });

    it('accepts an offer and creates a pending booking without reserving seats twice', async () => {
        const { repository, waitlist, tier } = await setup();

        await fillTier(repository, tier);

        const entry = await waitlist.join('attendee-1', {
            tierId: tier.id,
            quantity: 1,
        });

        await repository.releaseSeats(tier.id, 1);

        const offer = await waitlist.offerNext(tier.id);

        const booking = await waitlist.accept('attendee-1', offer.id);

        assert.equal(booking.userId, 'attendee-1');
        assert.equal(booking.tierId, tier.id);
        assert.equal(booking.quantity, 1);
        assert.equal(booking.amountCents, 5000);
        assert.equal(booking.status, 'pending');

        const acceptedOffer = await repository.findWaitlistOffer(offer.id);
        assert.equal(acceptedOffer.status, 'accepted');

        const acceptedEntry = await repository.findWaitlistEntry(entry.id);
        assert.equal(acceptedEntry.status, 'accepted');

        const updatedTier = await repository.findTier(tier.id);
        assert.equal(updatedTier.sold, 2);
    });
    it('prevents another attendee from accepting an offer', async () => {
        const { repository, waitlist, tier } = await setup();

        await fillTier(repository, tier);

        await waitlist.join('attendee-1', {
            tierId: tier.id,
            quantity: 1,
        });

        await repository.releaseSeats(tier.id, 1);

        const offer = await waitlist.offerNext(tier.id);

        await assert.rejects(
            waitlist.accept('attendee-2', offer.id),
            (error) =>
                error instanceof DomainError &&
                error.code === 'FORBIDDEN',
        );

        const unchangedOffer = await repository.findWaitlistOffer(offer.id);
        assert.equal(unchangedOffer.status, 'offered');

        const updatedTier = await repository.findTier(tier.id);
        assert.equal(updatedTier.sold, 2);
    });

    it('rejects an expired offer and releases its seats', async () => {
        const { repository, waitlist, tier, setNow } = await setup();

        await fillTier(repository, tier);

        const entry = await waitlist.join('attendee-1', {
            tierId: tier.id,
            quantity: 1,
        });

        await repository.releaseSeats(tier.id, 1);

        const offer = await waitlist.offerNext(tier.id);

        setNow('2026-11-01T10:10:00.000Z');

        await assert.rejects(
            waitlist.accept('attendee-1', offer.id),
            (error) =>
                error instanceof DomainError &&
                error.code === 'OFFER_EXPIRED',
        );

        const expiredOffer = await repository.findWaitlistOffer(offer.id);
        assert.equal(expiredOffer.status, 'expired');

        const expiredEntry = await repository.findWaitlistEntry(entry.id);
        assert.equal(expiredEntry.status, 'expired');

        const updatedTier = await repository.findTier(tier.id);
        assert.equal(updatedTier.sold, 1);
    });

    it('prevents an attendee from accepting the same offer twice', async () => {
        const { repository, waitlist, tier } = await setup();

        await fillTier(repository, tier);

        await waitlist.join('attendee-1', {
            tierId: tier.id,
            quantity: 1,
        });

        await repository.releaseSeats(tier.id, 1);

        const offer = await waitlist.offerNext(tier.id);

        const firstBooking = await waitlist.accept('attendee-1', offer.id);

        await assert.rejects(
            waitlist.accept('attendee-1', offer.id),
            (error) =>
                error instanceof DomainError &&
                error.code === 'OFFER_EXPIRED',
        );

        const bookings = await repository.listBookingsForUser('attendee-1');
        assert.equal(bookings.length, 1);
        assert.equal(bookings[0].reference, firstBooking.reference);

        const updatedTier = await repository.findTier(tier.id);
        assert.equal(updatedTier.sold, 2);
    });

});

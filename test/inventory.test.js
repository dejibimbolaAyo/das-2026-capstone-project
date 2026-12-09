import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  createStore,
  createEvent,
  addTier,
  publishEvent,
  unpublishEvent,
  bookTickets,
  cancelBooking,
  joinWaitlist,
  offerNextOnWaitlist,
  findBookingByReference,
  seatsLeft,
  listEventSummaries,
} from '../src/domain/inventory.js';
import { DomainError } from '../src/domain/errors.js';
import { searchEvents } from '../src/domain/eventSearch.js';

const throwsCode = (fn, code) =>
  assert.throws(fn, (error) => error instanceof DomainError && error.code === code);

describe('inventory', () => {
  let store;
  let event;
  let tier;

  beforeEach(() => {
    store = createStore();
    event = createEvent(store, {
      title: 'Test Event',
      city: 'Lagos',
      startsAt: '2026-12-05T17:00:00Z',
      organizerId: 'org-1',
    });
    tier = addTier(store, event.id, { name: 'General', priceCents: 2500, capacity: 3 });
  });

  describe('creating events and tiers', () => {
    it('starts events as drafts', () => {
      assert.equal(event.status, 'draft');
      assert.ok(event.id);
      assert.equal(listEventSummaries(store).some((summary) => summary.id === event.id), false);

      const another = createEvent(store, {
        title: 'Another Event',
        city: 'Abuja',
        startsAt: '2026-12-05',
      });
      assert.notEqual(event.id, another.id);
    });

    it('rejects invalid event and tier input without saving anything', () => {
      const eventCount = store.events.size;
      for (const input of [
        { title: ' ', city: 'x', startsAt: '2026-12-05' },
        { title: 'x', city: ' ', startsAt: '2026-12-05' },
        { title: 'x', city: 'x', startsAt: 'nope' },
        { title: 'x', city: 'x', startsAt: '2026-02-30T17:00:00Z' },
      ]) {
        throwsCode(() => createEvent(store, input), 'VALIDATION');
      }
      assert.equal(store.events.size, eventCount);

      const tierCount = store.tiers.size;
      throwsCode(() => addTier(store, event.id, { name: 'x', priceCents: 19.99, capacity: 5 }), 'VALIDATION');
      throwsCode(() => addTier(store, event.id, { name: 'x', priceCents: 100, capacity: 0 }), 'VALIDATION');
      assert.equal(store.tiers.size, tierCount);
    });

    it('saves a new tier with no tickets sold and full capacity left', () => {
      const added = addTier(store, event.id, { name: 'Balcony', priceCents: 500000, capacity: 100 });
      assert.equal(added.sold, 0);
      assert.equal(seatsLeft(added), 100);
    });

    it('rejects adding a tier to a missing event', () => {
      throwsCode(
        () => addTier(store, 'missing-event', { name: 'General', priceCents: 500000, capacity: 100 }),
        'NOT_FOUND',
      );
    });

    it('cannot publish an event with no tiers', () => {
      const empty = createEvent(store, { title: 'Empty', city: 'Abuja', startsAt: '2026-12-06' });
      throwsCode(() => publishEvent(store, empty.id), 'INVALID_STATE');
      assert.equal(publishEvent(store, event.id).status, 'published');
    });

    it('publishes into attendee search, then unpublishes out of it', () => {
      publishEvent(store, event.id);
      assert.deepEqual(searchEvents(listEventSummaries(store), { q: 'test event' }).map((item) => item.id), [event.id]);

      assert.equal(unpublishEvent(store, event.id).status, 'draft');
      assert.deepEqual(searchEvents(listEventSummaries(store), {}).map((item) => item.id), []);
      assert.equal(listEventSummaries(store, { publishedOnly: false }).length, 1);
    });

    it('rejects publishing or unpublishing a missing event', () => {
      throwsCode(() => publishEvent(store, 'missing-event'), 'NOT_FOUND');
      throwsCode(() => unpublishEvent(store, 'missing-event'), 'NOT_FOUND');
    });
  });

  describe('booking', () => {
    it('reduces the seats left and prices in whole cents', () => {
      publishEvent(store, event.id);
      const booking = bookTickets(store, tier.id, 'ada', 2);
      assert.equal(booking.amountCents, 5000);
      assert.equal(booking.status, 'pending');
      assert.equal(seatsLeft(tier), 1);
    });

    it('rejects a booking bigger than the seats left, and changes nothing', () => {
      publishEvent(store, event.id);
      bookTickets(store, tier.id, 'ada', 2);
      const bookingCount = store.bookings.size;
      throwsCode(() => bookTickets(store, tier.id, 'bayo', 2), 'SOLD_OUT');
      assert.equal(seatsLeft(tier), 1);
      assert.equal(store.bookings.size, bookingCount);
    });

    it('lets the last ticket be booked, then reports sold out', () => {
      bookTickets(store, tier.id, 'ada', 3);
      assert.equal(seatsLeft(tier), 0);
      throwsCode(() => bookTickets(store, tier.id, 'bayo', 1), 'SOLD_OUT');
    });

    it('validates the quantity', () => {
      const bookingCount = store.bookings.size;
      for (const bad of [0, -1, 1.5, 11, '2', undefined]) {
        throwsCode(() => bookTickets(store, tier.id, 'ada', bad), 'VALIDATION');
      }
      assert.equal(store.bookings.size, bookingCount);
    });

    it('finds a booking by its reference code', () => {
      const booking = bookTickets(store, tier.id, 'ada', 1);
      assert.match(booking.reference, /^[A-Z2-9]{8}$/);
      assert.equal(findBookingByReference(store, booking.reference), booking);
      assert.equal(findBookingByReference(store, 'NOPE0000'), undefined);
    });
  });

  describe('cancelling', () => {
    it('gives the seats back', () => {
      const booking = bookTickets(store, tier.id, 'ada', 2);
      cancelBooking(store, booking.reference);
      assert.equal(seatsLeft(tier), 3);
      assert.equal(booking.status, 'cancelled');
    });

    it('cannot be done twice (seats are released once)', () => {
      const booking = bookTickets(store, tier.id, 'ada', 2);
      cancelBooking(store, booking.reference);
      throwsCode(() => cancelBooking(store, booking.reference), 'INVALID_STATE');
      assert.equal(seatsLeft(tier), 3);
    });
  });

  describe('waitlist', () => {
    it('only opens when the tier cannot satisfy the request', () => {
      throwsCode(() => joinWaitlist(store, tier.id, 'ada', 1), 'NOT_SOLD_OUT');
      bookTickets(store, tier.id, 'bayo', 3);
      assert.deepEqual(joinWaitlist(store, tier.id, 'ada', 1), { position: 1 });
      assert.deepEqual(joinWaitlist(store, tier.id, 'chidi', 1), { position: 2 });
    });

    it('offers seats first come, first served', () => {
      const booking = bookTickets(store, tier.id, 'bayo', 3);
      joinWaitlist(store, tier.id, 'ada', 1);
      joinWaitlist(store, tier.id, 'chidi', 1);
      assert.equal(offerNextOnWaitlist(store, tier.id), undefined, 'no seats yet');
      cancelBooking(store, booking.reference);
      assert.equal(offerNextOnWaitlist(store, tier.id).userId, 'ada');
      assert.equal(offerNextOnWaitlist(store, tier.id).userId, 'chidi');
    });
  });
});

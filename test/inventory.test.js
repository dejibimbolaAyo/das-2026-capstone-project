import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createStore,
  createEvent,
  addTier,
  bookTickets,
  seatsLeft,
  publishEvent,
  unpublishEvent,
  listEventSummaries,
} from '../src/domain/inventory.js';
import { DomainError } from '../src/domain/errors.js';

const isCode = (code) => (error) => error instanceof DomainError && error.code === code;

function draftEvent(store, overrides = {}) {
  return createEvent(store, {
    title: 'Lagos Tech Meetup',
    city: 'Lagos',
    venue: 'Yaba Hub',
    startsAt: '2026-12-05T17:00:00Z',
    organizerId: 'org1',
    ...overrides,
  });
}

// ---- S02: create an event ----

test('S02: a valid event is saved as a draft with a new id and is not on the public list', () => {
  const store = createStore();
  const first = draftEvent(store);
  const second = draftEvent(store, { title: 'Second' });
  assert.equal(first.status, 'draft');
  assert.ok(first.id);
  assert.notEqual(first.id, second.id);
  assert.deepEqual(listEventSummaries(store), []);
});

test('S02: a missing title or city, or a bad date, is rejected with VALIDATION and nothing is saved', () => {
  const store = createStore();
  assert.throws(() => draftEvent(store, { title: '' }), isCode('VALIDATION'));
  assert.throws(() => draftEvent(store, { city: '   ' }), isCode('VALIDATION'));
  assert.throws(() => draftEvent(store, { startsAt: 'not a date' }), isCode('VALIDATION'));
  assert.throws(() => draftEvent(store, { startsAt: undefined }), isCode('VALIDATION'));
  assert.equal(store.events.size, 0);
});

// ---- S03: ticket tiers ----

test('S03: a tier is saved with 0 sold and all seats left', () => {
  const store = createStore();
  const event = draftEvent(store);
  const tier = addTier(store, event.id, { name: 'General', priceCents: 500000, capacity: 100 });
  assert.equal(tier.sold, 0);
  assert.equal(seatsLeft(tier), 100);
});

test('S03: a price that is not a whole number, or a capacity below 1, is rejected with VALIDATION', () => {
  const store = createStore();
  const event = draftEvent(store);
  assert.throws(() => addTier(store, event.id, { name: 'G', priceCents: 99.5, capacity: 10 }), isCode('VALIDATION'));
  assert.throws(() => addTier(store, event.id, { name: 'G', priceCents: 100, capacity: 0 }), isCode('VALIDATION'));
  assert.equal(event.tierIds.length, 0);
});

test('S03: adding a tier to an event that does not exist is NOT_FOUND', () => {
  const store = createStore();
  assert.throws(() => addTier(store, 'missing', { name: 'G', priceCents: 100, capacity: 10 }), isCode('NOT_FOUND'));
});

// ---- S04: publish and unpublish (our three criteria) ----

test('S04: publishing a draft that has a tier makes it appear on the public list', () => {
  const store = createStore();
  const event = draftEvent(store);
  addTier(store, event.id, { name: 'General', priceCents: 1000, capacity: 5 });
  publishEvent(store, event.id);
  assert.equal(event.status, 'published');
  assert.deepEqual(listEventSummaries(store).map((e) => e.id), [event.id]);
});

test('S04: publishing an event with no ticket tiers is INVALID_STATE and it stays a draft', () => {
  const store = createStore();
  const event = draftEvent(store);
  assert.throws(() => publishEvent(store, event.id), isCode('INVALID_STATE'));
  assert.equal(event.status, 'draft');
  assert.deepEqual(listEventSummaries(store), []);
});

test('S04: unpublishing a published event hides it from the public list again', () => {
  const store = createStore();
  const event = draftEvent(store);
  addTier(store, event.id, { name: 'General', priceCents: 1000, capacity: 5 });
  publishEvent(store, event.id);
  unpublishEvent(store, event.id);
  assert.equal(event.status, 'draft');
  assert.deepEqual(listEventSummaries(store), []);
  // ...but the organizer can still see it.
  assert.equal(listEventSummaries(store, { publishedOnly: false }).length, 1);
});

test('S04: an event that does not exist is NOT_FOUND; publishing twice is INVALID_STATE', () => {
  const store = createStore();
  assert.throws(() => publishEvent(store, 'missing'), isCode('NOT_FOUND'));
  assert.throws(() => unpublishEvent(store, 'missing'), isCode('NOT_FOUND'));
  const event = draftEvent(store);
  addTier(store, event.id, { name: 'General', priceCents: 1000, capacity: 5 });
  publishEvent(store, event.id);
  assert.throws(() => publishEvent(store, event.id), isCode('INVALID_STATE'));
  unpublishEvent(store, event.id);
  assert.throws(() => unpublishEvent(store, event.id), isCode('INVALID_STATE'));
});

test('listEventSummaries gives the cheapest price and the seats left across tiers', () => {
  const store = createStore();
  const event = draftEvent(store);
  addTier(store, event.id, { name: 'VIP', priceCents: 900000, capacity: 5 });
  const general = addTier(store, event.id, { name: 'General', priceCents: 500000, capacity: 100 });
  publishEvent(store, event.id);
  bookTickets(store, general.id, 'ada', 2);
  const [summary] = listEventSummaries(store);
  assert.equal(summary.cheapestPriceCents, 500000);
  assert.equal(summary.seatsLeft, 103);
});

// ---- S06: book tickets ----

function publishedWithSeats(seats) {
  const store = createStore();
  const event = draftEvent(store);
  const tier = addTier(store, event.id, { name: 'General', priceCents: 500000, capacity: seats });
  publishEvent(store, event.id);
  return { store, tier };
}

test('S06: booking 2 of 3 seats makes a pending booking priced in whole cents and leaves 1 seat', () => {
  const { store, tier } = publishedWithSeats(3);
  const booking = bookTickets(store, tier.id, 'ada', 2);
  assert.equal(booking.status, 'pending');
  assert.equal(booking.quantity, 2);
  assert.equal(booking.amountCents, 1000000);
  assert.ok(Number.isInteger(booking.amountCents));
  assert.equal(seatsLeft(tier), 1);
});

test('S06: booking more seats than are left is SOLD_OUT and nothing changes', () => {
  const { store, tier } = publishedWithSeats(1);
  assert.throws(() => bookTickets(store, tier.id, 'ada', 2), isCode('SOLD_OUT'));
  assert.equal(seatsLeft(tier), 1);
  assert.equal(store.bookings.size, 0);
});

test('S06: a quantity of 0, negative, fractional or over 10 is VALIDATION', () => {
  const { store, tier } = publishedWithSeats(50);
  for (const quantity of [0, -1, 1.5, 11]) {
    assert.throws(() => bookTickets(store, tier.id, 'ada', quantity), isCode('VALIDATION'));
  }
  assert.equal(seatsLeft(tier), 50);
});
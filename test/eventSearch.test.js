import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterEvents, sortEvents, searchEvents } from '../src/domain/eventSearch.js';
import { DomainError } from '../src/domain/errors.js';

const isCode = (code) => (error) => error instanceof DomainError && error.code === code;

function summary(overrides) {
  return {
    id: 'x',
    title: 'Event',
    city: 'Lagos',
    venue: '',
    startsAt: '2026-12-01T10:00:00.000Z',
    status: 'published',
    cheapestPriceCents: 1000,
    seatsLeft: 10,
    ...overrides,
  };
}

const titles = (list) => list.map((e) => e.title);

// ---- S05: search ----

test('S05: searching "JAZZ" returns only Abuja Jazz Night', () => {
  const events = [
    summary({ id: '1', title: 'Lagos Tech Meetup', city: 'Lagos' }),
    summary({ id: '2', title: 'Abuja Jazz Night', city: 'Abuja' }),
  ];
  assert.deepEqual(titles(filterEvents(events, { q: 'JAZZ' })), ['Abuja Jazz Night']);
});

test('S05: the search text also matches the venue', () => {
  const events = [summary({ id: '1', title: 'A', venue: 'Eko Hotel' }), summary({ id: '2', title: 'B', venue: 'Yaba' })];
  assert.deepEqual(titles(filterEvents(events, { q: 'eko' })), ['A']);
});

test('S05: filtering by city "lagos" returns only Lagos events, whatever the capital letters', () => {
  const events = [
    summary({ id: '1', title: 'One', city: 'Lagos' }),
    summary({ id: '2', title: 'Two', city: 'Abuja' }),
    summary({ id: '3', title: 'Three', city: 'LAGOS' }),
  ];
  assert.deepEqual(titles(filterEvents(events, { city: 'lagos' })), ['One', 'Three']);
});

// ---- S05: price ----

test('S05: a maximum price keeps only affordable events, cheapest first, and drops events with no tiers', () => {
  const events = [
    summary({ id: '1', title: 'Pricey', cheapestPriceCents: 900000 }),
    summary({ id: '2', title: 'Mid', cheapestPriceCents: 500000 }),
    summary({ id: '3', title: 'Cheap', cheapestPriceCents: 100000 }),
    summary({ id: '4', title: 'No tiers', cheapestPriceCents: null, seatsLeft: 0 }),
  ];
  const result = searchEvents(events, { maxPriceCents: 500000 }, 'price');
  assert.deepEqual(titles(result), ['Cheap', 'Mid']);
});

test('S05: sorting by price puts an event with no price last', () => {
  const events = [
    summary({ id: '1', title: 'No tiers', cheapestPriceCents: null }),
    summary({ id: '2', title: 'Cheap', cheapestPriceCents: 100 }),
  ];
  assert.deepEqual(titles(sortEvents(events, 'price')), ['Cheap', 'No tiers']);
});

// ---- S05: dates ----

test('S05: sorting by date puts the earlier event first and same-day events stay in title order', () => {
  const events = [
    summary({ id: '1', title: 'Zebra Fest', startsAt: '2026-12-05T09:00:00.000Z' }),
    summary({ id: '2', title: 'Later', startsAt: '2026-12-09T09:00:00.000Z' }),
    summary({ id: '3', title: 'Alpha Fest', startsAt: '2026-12-05T09:00:00.000Z' }),
    summary({ id: '4', title: 'Earliest', startsAt: '2026-12-01T09:00:00.000Z' }),
  ];
  assert.deepEqual(titles(sortEvents(events, 'date')), ['Earliest', 'Alpha Fest', 'Zebra Fest', 'Later']);
});

test('S05: an event at 5 PM on 5 December is included when filtering up to 2026-12-05', () => {
  const events = [
    summary({ id: '1', title: 'Evening', startsAt: '2026-12-05T17:00:00.000Z' }),
    summary({ id: '2', title: 'Next day', startsAt: '2026-12-06T00:00:00.000Z' }),
  ];
  assert.deepEqual(titles(filterEvents(events, { to: '2026-12-05' })), ['Evening']);
});

test('S05: "from" is inclusive', () => {
  const events = [
    summary({ id: '1', title: 'Before', startsAt: '2026-12-04T23:59:00.000Z' }),
    summary({ id: '2', title: 'On the day', startsAt: '2026-12-05T00:00:00.000Z' }),
  ];
  assert.deepEqual(titles(filterEvents(events, { from: '2026-12-05' })), ['On the day']);
});

// ---- S05: availability ----

test('S05: sorting by availability puts the most seats left first; onlyAvailable drops sold-out events', () => {
  const events = [
    summary({ id: '1', title: 'Few', seatsLeft: 2 }),
    summary({ id: '2', title: 'Sold out', seatsLeft: 0 }),
    summary({ id: '3', title: 'Many', seatsLeft: 50 }),
  ];
  assert.deepEqual(titles(sortEvents(events, 'availability')), ['Many', 'Few', 'Sold out']);
  assert.deepEqual(titles(filterEvents(events, { onlyAvailable: true })), ['Few', 'Many']);
});

// ---- S05: validation ----

test('S05: a bad date, a price that is not a whole number, or an unknown sort option is VALIDATION', () => {
  const events = [summary({ id: '1' })];
  assert.throws(() => filterEvents(events, { from: 'yesterday' }), isCode('VALIDATION'));
  assert.throws(() => filterEvents(events, { to: '2026-02-31' }), isCode('VALIDATION'));
  assert.throws(() => filterEvents(events, { maxPriceCents: 99.5 }), isCode('VALIDATION'));
  assert.throws(() => filterEvents(events, { maxPriceCents: '500' }), isCode('VALIDATION'));
  assert.throws(() => sortEvents(events, 'popularity'), isCode('VALIDATION'));
  assert.throws(() => searchEvents(events, {}, 'popularity'), isCode('VALIDATION'));
});

test('S05: bad input is rejected even when the list is empty', () => {
  assert.throws(() => filterEvents([], { from: 'nope' }), isCode('VALIDATION'));
  assert.throws(() => sortEvents([], 'nope'), isCode('VALIDATION'));
});

// ---- S05: the original list is unchanged ----

test('S05: searching, filtering and sorting never change the original list', () => {
  const events = [
    summary({ id: '1', title: 'B', cheapestPriceCents: 300 }),
    summary({ id: '2', title: 'A', cheapestPriceCents: 100 }),
    summary({ id: '3', title: 'C', cheapestPriceCents: 200 }),
  ];
  const copy = structuredClone(events);
  Object.freeze(events);
  events.forEach(Object.freeze);

  filterEvents(events, { q: 'a', maxPriceCents: 250 });
  sortEvents(events, 'price');
  const result = searchEvents(events, { city: 'lagos' }, 'date');

  assert.deepEqual(events, copy);
  assert.notEqual(result, events);
});

test('an empty list gives an empty list', () => {
  assert.deepEqual(searchEvents([], { q: 'x', maxPriceCents: 10 }, 'price'), []);
});

test('no criteria returns every event, in the order asked for', () => {
  const events = [summary({ id: '2', title: 'B' }), summary({ id: '1', title: 'A' })];
  assert.deepEqual(titles(searchEvents(events)), ['A', 'B']);
});
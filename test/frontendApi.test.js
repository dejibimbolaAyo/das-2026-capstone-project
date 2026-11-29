
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  listEvents,
  listCities,
  getEvent,
  createBooking,
  pay
} from '../public/js/api.js';

import { mockEvents } from '../public/js/mockData.js';

// Save the original ticket numbers so each test starts with clean data
const originalSoldCounts = mockEvents.map(event =>
  event.tiers.map(tier => tier.sold)
);

// Restore ticket numbers after every test
afterEach(() => {
  mockEvents.forEach((event, eventIndex) => {
    event.tiers.forEach((tier, tierIndex) => {
      tier.sold = originalSoldCounts[eventIndex][tierIndex];
    });
  });
});

test('lists all published events', async () => {
  const events = await listEvents();

  assert.equal(events.length, 3);
});

test('searches events by title', async () => {
  const events = await listEvents({
    query: 'tech innovation'
  });

  assert.equal(events.length, 1);
  assert.equal(events[0].id, 'event-001');
});

test('searches events by venue', async () => {
  const events = await listEvents({
    query: 'Arts and Culture'
  });

  assert.equal(events.length, 1);
  assert.equal(events[0].id, 'event-002');
});

test('filters events by city', async () => {
  const events = await listEvents({
    city: 'abuja'
  });

  assert.equal(events.length, 1);
  assert.equal(events[0].city, 'Abuja');
});

test('filters events by maximum ticket price', async () => {
  const events = await listEvents({
    maxPriceCents: 200000
  });

  assert.equal(events.length, 2);
  assert.ok(events.every(event =>
    event.tiers.some(tier => tier.priceCents <= 200000)
  ));
});

test('sorts events by lowest ticket price', async () => {
  const events = await listEvents({
    sortBy: 'price'
  });

  assert.deepEqual(
    events.map(event => event.id),
    ['event-002', 'event-003', 'event-001']
  );
});

test('returns the correct event by ID', async () => {
  const event = await getEvent('event-001');

  assert.equal(event.title, 'Tech Innovation Summit');
});

test('rejects an event that does not exist', async () => {
  await assert.rejects(
    getEvent('event-999'),
    /Event not found/
  );
});

test('rejects booking a sold-out ticket tier', async () => {
  await assert.rejects(
    createBooking('tier-002', 1),
    /Not enough tickets available/
  );
});

test('rejects invalid ticket quantities', async () => {
  await assert.rejects(createBooking('tier-003', 0));
  await assert.rejects(createBooking('tier-003', 11));
  await assert.rejects(createBooking('tier-003', 1.5));
});

test('rejects a ticket tier that does not exist', async () => {
  await assert.rejects(
    createBooking('tier-999', 1),
    /Ticket tier not found/
  );
});

test('creates a booking with the correct details', async () => {
  const booking = await createBooking('tier-003', 2);

  assert.equal(booking.tierId, 'tier-003');
  assert.equal(booking.quantity, 2);
  assert.equal(booking.totalCents, 300000);
  assert.equal(booking.status, 'PENDING');
  assert.ok(booking.expiresAt > Date.now());
});

test('allows a customer to retry payment after a declined card', async () => {
  const booking = await createBooking('tier-003', 1);

  await assert.rejects(
    pay(booking.reference, '4000000000000002'),
    /Payment declined/
  );

  const paidBooking = await pay(
    booking.reference,
    '4242424242424242'
  );

  assert.equal(paidBooking.status, 'PAID');
});

test('rejects an invalid card number', async () => {
  const booking = await createBooking('tier-003', 1);

  await assert.rejects(
    pay(booking.reference, '123'),
    /Enter a valid card number/
  );
});

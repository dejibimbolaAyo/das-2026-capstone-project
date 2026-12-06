import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createEventService } from '../src/services/eventService.js';
import { createBookingService } from '../src/services/bookingService.js';

async function setupSqlite(capacity = 10) {
  const db = openDatabase(':memory:');
  const repo = createSqliteRepository(db);
  const events = createEventService({ repo });
  const bookings = createBookingService({ repo, payments: createMockPaymentGateway() });

  const event = await events.createEvent('org1', {
    title: 'Lagos Tech Meetup',
    city: 'Lagos',
    venue: 'Yaba Hub',
    startsAt: '2026-12-20T17:00:00Z',
  });
  const tier = await events.addTier('org1', event.id, { name: 'General', priceCents: 500000, capacity });
  await events.publishEvent('org1', event.id);
  return { db, repo, bookings, event, tier };
}

test('S08: 50 concurrent bookings for the last seat — exactly 1 succeeds and 49 get SOLD_OUT', async () => {
  const { db, repo, bookings, tier } = await setupSqlite(10);
  await bookings.book('first', { tierId: tier.id, quantity: 9 });

  const results = await Promise.allSettled(
    Array.from({ length: 50 }, (_, i) => bookings.book(`user_${i}`, { tierId: tier.id, quantity: 1 })),
  );

  const succeeded = results.filter((r) => r.status === 'fulfilled');
  const soldOut = results.filter((r) => r.status === 'rejected' && r.reason?.code === 'SOLD_OUT');

  assert.equal(succeeded.length, 1);
  assert.equal(soldOut.length, 49);
  assert.equal((await repo.getTier(tier.id)).sold, 10);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM bookings').get().c, 2);
});

test('S08: concurrent multi-seat bookings never exceed capacity', async () => {
  const { repo, bookings, tier } = await setupSqlite(5);
  const results = await Promise.allSettled(
    Array.from({ length: 10 }, (_, i) => bookings.book(`user_${i}`, { tierId: tier.id, quantity: 2 })),
  );

  const succeeded = results.filter((r) => r.status === 'fulfilled');
  assert.equal(succeeded.length, 2); // 2 x 2 = 4 seats; 1 seat left cannot fit another 2
  assert.equal((await repo.getTier(tier.id)).sold, 4);
});

test('SQLite repository persists bookings and releases seats on cancel', async () => {
  const { repo, bookings, tier } = await setupSqlite(3);
  const booking = await bookings.book('ada', { tierId: tier.id, quantity: 2 });
  assert.equal((await repo.getTier(tier.id)).sold, 2);

  await bookings.cancel('ada', booking.reference);
  assert.equal((await repo.getTier(tier.id)).sold, 0);
  assert.equal((await bookings.getBooking('ada', booking.reference)).status, 'cancelled');
});
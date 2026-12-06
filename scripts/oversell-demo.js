// Fires 50 concurrent bookings at the last remaining seat.
import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createEventService } from '../src/services/eventService.js';
import { createBookingService } from '../src/services/bookingService.js';

const db = openDatabase(':memory:');
const repo = createSqliteRepository(db);
const events = createEventService({ repo });
const bookings = createBookingService({ repo, payments: createMockPaymentGateway() });

const event = await events.createEvent('org1', {
  title: 'Sold Out Concert',
  city: 'Lagos',
  venue: 'Eko Hotel',
  startsAt: '2026-12-20T19:00:00Z',
});
const tier = await events.addTier('org1', event.id, { name: 'VIP', priceCents: 1000000, capacity: 10 });
await events.publishEvent('org1', event.id);

// Fill 9 of 10 seats first so only 1 seat is left.
await bookings.book('early_bird', { tierId: tier.id, quantity: 9 });

// Fire 50 requests for the last seat at the exact same moment.
const results = await Promise.allSettled(
  Array.from({ length: 50 }, (_, i) => bookings.book(`user_${i}`, { tierId: tier.id, quantity: 1 })),
);

const succeeded = results.filter((r) => r.status === 'fulfilled').length;
const soldOut = results.filter((r) => r.status === 'rejected' && r.reason?.code === 'SOLD_OUT').length;
const totalBookings = db.prepare('SELECT COUNT(*) AS count FROM bookings').get().count;
const finalTier = await repo.getTier(tier.id);

console.log(`50 concurrent requests for 1 last seat:`);
console.log(`  Succeeded: ${succeeded}`);
console.log(`  SOLD_OUT:  ${soldOut}`);
console.log(`  Tier sold: ${finalTier.sold} / ${finalTier.capacity}`);
console.log(`  Rows in bookings table: ${totalBookings}`);
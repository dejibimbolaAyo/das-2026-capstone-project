// Build 10: S10, unpaid bookings expire. The job is called directly after the
// fake clock moves, so no test waits for real time.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MINUTE } from '../src/lib/clock.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createShop } from './helpers/shop.js';

const REPOSITORIES = { memory: createMemoryRepository, sqlite: createSqliteRepository };

for (const [name, makeRepository] of Object.entries(REPOSITORIES)) {
  describe(`S10 unpaid bookings expire (${name} repository)`, () => {
    it('a pending booking older than the hold time is cancelled and its seats released once', async () => {
      const shop = createShop(makeRepository(), { holdMinutes: 10 });
      const tier = await shop.makeTier({ capacity: 3 });
      const booking = await shop.bookings.book('ada', { tierId: tier.id, quantity: 2 });
      assert.equal(await shop.sold(tier), 2);

      shop.clock.advance(11 * MINUTE);
      assert.deepEqual(await shop.runJob(), { expiredBookings: 1, expiredOffers: 0 });

      assert.equal((await shop.bookings.getBooking('ada', booking.reference)).status, 'cancelled');
      assert.equal(await shop.sold(tier), 0);
      // Running it again changes nothing.
      assert.deepEqual(await shop.runJob(), { expiredBookings: 0, expiredOffers: 0 });
      assert.equal(await shop.sold(tier), 0);
    });

    it('a booking still inside the hold time is left alone', async () => {
      const shop = createShop(makeRepository(), { holdMinutes: 10 });
      const tier = await shop.makeTier();
      await shop.bookings.book('ada', { tierId: tier.id, quantity: 1 });
      shop.clock.advance(9 * MINUTE);
      assert.equal((await shop.runJob()).expiredBookings, 0);
      assert.equal(await shop.sold(tier), 1);
    });

    it('a paid booking is never touched by the job', async () => {
      const shop = createShop(makeRepository(), { holdMinutes: 10 });
      const tier = await shop.makeTier();
      const paid = await shop.paidBooking('ada', tier);
      shop.clock.advance(60 * MINUTE);
      await shop.runJob();
      assert.equal((await shop.bookings.getBooking('ada', paid.reference)).status, 'paid');
      assert.equal(await shop.sold(tier), 1);
    });

    it('paying an expired booking is refused: BOOKING_EXPIRED, even before the job runs', async () => {
      const shop = createShop(makeRepository(), { holdMinutes: 10 });
      const tier = await shop.makeTier({ capacity: 1 });
      const booking = await shop.bookings.book('ada', { tierId: tier.id, quantity: 1 });
      shop.clock.advance(11 * MINUTE);
      await assert.rejects(
        () => shop.bookings.pay('ada', booking.reference, { paymentToken: 'tok_success' }),
        { code: 'BOOKING_EXPIRED' },
      );
      assert.equal(shop.gateway.chargeCount, 0, 'no money moved');
      assert.equal(await shop.sold(tier), 0);
    });

    it('expired seats are offered straight to the waitlist', async () => {
      const shop = createShop(makeRepository(), { holdMinutes: 10 });
      const tier = await shop.makeTier({ capacity: 1 });
      await shop.bookings.book('ada', { tierId: tier.id, quantity: 1 });
      const entry = await shop.waitlist.join('bayo', tier.id, { quantity: 1 });
      shop.clock.advance(11 * MINUTE);
      await shop.runJob();
      assert.equal((await shop.repository.findWaitlistEntry(entry.id)).status, 'offered');
      assert.equal(await shop.sold(tier), 1);
    });
  });
}

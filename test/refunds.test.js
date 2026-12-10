// Build 10: cancelling and refunding, end to end through the services.
// Runs on both repositories, so SQLite must behave like the in-memory one.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DAY } from '../src/lib/clock.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createShop } from './helpers/shop.js';

const REPOSITORIES = { memory: createMemoryRepository, sqlite: createSqliteRepository };

for (const [name, makeRepository] of Object.entries(REPOSITORIES)) {
  describe(`S09 refunds (${name} repository)`, () => {
    it('10 days away: 100% back, and the seats are released once', async () => {
      const shop = createShop(makeRepository());
      const tier = await shop.makeTier({ startsInDays: 10, capacity: 2, priceCents: 10000 });
      const paid = await shop.paidBooking('ada', tier, 2);
      assert.equal(await shop.sold(tier), 2);

      const result = await shop.bookings.cancel('ada', paid.reference);

      assert.equal(result.status, 'refunded');
      assert.equal(result.refundCents, 20000);
      assert.equal(shop.gateway.refundedCents, 20000);
      assert.equal(await shop.sold(tier), 0);
    });

    it('3 days away: 50% back', async () => {
      const shop = createShop(makeRepository());
      const tier = await shop.makeTier({ startsInDays: 3, priceCents: 10000 });
      const paid = await shop.paidBooking('ada', tier);
      const result = await shop.bookings.cancel('ada', paid.reference);
      assert.equal(result.refundCents, 5000);
      assert.equal(shop.gateway.refundedCents, 5000);
    });

    it('1 day away: nothing back, but the seats are still released', async () => {
      const shop = createShop(makeRepository());
      const tier = await shop.makeTier({ startsInDays: 1 });
      const paid = await shop.paidBooking('ada', tier);
      const result = await shop.bookings.cancel('ada', paid.reference);
      assert.equal(result.status, 'cancelled');
      assert.equal(shop.gateway.refundCount, 0);
      assert.equal(await shop.sold(tier), 0);
    });

    it('cancelling twice is refused and the seats are not released a second time', async () => {
      const shop = createShop(makeRepository());
      const tier = await shop.makeTier({ startsInDays: 10, capacity: 5 });
      const mine = await shop.paidBooking('ada', tier, 1);
      await shop.paidBooking('bayo', tier, 2); // someone else holds 2 seats
      await shop.bookings.cancel('ada', mine.reference);
      await assert.rejects(() => shop.bookings.cancel('ada', mine.reference), { code: 'INVALID_TRANSITION' });
      assert.equal(await shop.sold(tier), 2, "Ada's second cancel must not free Bayo's seats");
      assert.equal(shop.gateway.refundCount, 1);
    });

    it('two cancel requests at the same moment: one refund, seats freed once', async () => {
      const shop = createShop(makeRepository());
      const tier = await shop.makeTier({ startsInDays: 10, capacity: 5 });
      const mine = await shop.paidBooking('ada', tier, 1);
      await shop.paidBooking('bayo', tier, 2);

      const results = await Promise.allSettled([
        shop.bookings.cancel('ada', mine.reference),
        shop.bookings.cancel('ada', mine.reference),
        shop.bookings.cancel('ada', mine.reference),
      ]);

      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
      assert.equal(shop.gateway.refundCount, 1);
      assert.equal(await shop.sold(tier), 2);
    });

    it('a checked-in ticket cannot be refunded', async () => {
      const shop = createShop(makeRepository());
      const tier = await shop.makeTier({ startsInDays: 10 });
      const paid = await shop.paidBooking('ada', tier);
      await shop.repository.updateBooking({ ...(await shop.repository.findBookingByReference(paid.reference)), status: 'checked_in' });
      await assert.rejects(() => shop.bookings.cancel('ada', paid.reference), { code: 'INVALID_TRANSITION' });
      assert.equal(shop.gateway.refundCount, 0);
    });

    it('after the event has started, a paid booking cannot be cancelled', async () => {
      const shop = createShop(makeRepository());
      const tier = await shop.makeTier({ startsInDays: 2 });
      const paid = await shop.paidBooking('ada', tier);
      shop.clock.advance(3 * DAY);
      await assert.rejects(() => shop.bookings.cancel('ada', paid.reference), { code: 'EVENT_STARTED' });
      assert.equal((await shop.bookings.getBooking('ada', paid.reference)).status, 'paid');
    });

    it('if the payment provider fails, the booking stays paid and the seats stay taken', async () => {
      const shop = createShop(makeRepository());
      const tier = await shop.makeTier({ startsInDays: 10 });
      const paid = await shop.paidBooking('ada', tier);
      shop.gateway.failRefunds = true;
      await assert.rejects(() => shop.bookings.cancel('ada', paid.reference), { code: 'REFUND_FAILED' });
      assert.equal((await shop.bookings.getBooking('ada', paid.reference)).status, 'paid');
      assert.equal(await shop.sold(tier), 1);

      shop.gateway.failRefunds = false; // the provider is back: try again
      assert.equal((await shop.bookings.cancel('ada', paid.reference)).status, 'refunded');
      assert.equal(await shop.sold(tier), 0);
    });

    it('the preview shows the refund before anything changes', async () => {
      const shop = createShop(makeRepository());
      const tier = await shop.makeTier({ startsInDays: 3, priceCents: 10000 });
      const paid = await shop.paidBooking('ada', tier);
      const preview = await shop.bookings.previewCancel('ada', paid.reference);
      assert.deepEqual(preview, { reference: paid.reference, status: 'paid', amountCents: 10000, percent: 50, refundCents: 5000 });
      assert.equal((await shop.bookings.getBooking('ada', paid.reference)).status, 'paid');
    });

    it("nobody can cancel someone else's booking", async () => {
      const shop = createShop(makeRepository());
      const tier = await shop.makeTier({ startsInDays: 10 });
      const paid = await shop.paidBooking('ada', tier);
      await assert.rejects(() => shop.bookings.cancel('bayo', paid.reference), { code: 'FORBIDDEN' });
    });
  });
}

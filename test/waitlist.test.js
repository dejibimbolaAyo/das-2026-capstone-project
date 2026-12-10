// Build 10: the waitlist. First come first served, offers HOLD the seats,
// unanswered offers pass to the next person.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MINUTE } from '../src/lib/clock.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createShop } from './helpers/shop.js';

const REPOSITORIES = { memory: createMemoryRepository, sqlite: createSqliteRepository };

// A sold-out tier: Zed holds both seats, with a paid booking.
async function soldOut(shop) {
  const tier = await shop.makeTier({ startsInDays: 10, capacity: 2, priceCents: 10000 });
  const zed = await shop.paidBooking('zed', tier, 2);
  return { tier, zed };
}

for (const [name, makeRepository] of Object.entries(REPOSITORIES)) {
  describe(`S11 join the waitlist (${name} repository)`, () => {
    it('adds the person at the end of the line', async () => {
      const shop = createShop(makeRepository());
      const { tier } = await soldOut(shop);
      const a = await shop.waitlist.join('a', tier.id, { quantity: 1 });
      const b = await shop.waitlist.join('b', tier.id, { quantity: 1 });
      assert.equal(a.position, 1);
      assert.equal(b.position, 2);
    });

    it('is refused while seats remain: NOT_SOLD_OUT', async () => {
      const shop = createShop(makeRepository());
      const tier = await shop.makeTier({ capacity: 5 });
      await assert.rejects(() => shop.waitlist.join('a', tier.id, { quantity: 1 }), { code: 'NOT_SOLD_OUT' });
    });

    it('is refused a second time: ALREADY_ON_WAITLIST', async () => {
      const shop = createShop(makeRepository());
      const { tier } = await soldOut(shop);
      await shop.waitlist.join('a', tier.id, { quantity: 1 });
      await assert.rejects(() => shop.waitlist.join('a', tier.id, { quantity: 1 }), { code: 'ALREADY_ON_WAITLIST' });
    });

    it('two clicks at the same moment add the person once', async () => {
      const shop = createShop(makeRepository());
      const { tier } = await soldOut(shop);
      const results = await Promise.allSettled([
        shop.waitlist.join('a', tier.id, { quantity: 1 }),
        shop.waitlist.join('a', tier.id, { quantity: 1 }),
      ]);
      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
      assert.equal((await shop.repository.listWaitingForTier(tier.id)).length, 1);
    });
  });

  describe(`S12 offers, in order, for a limited time (${name} repository)`, () => {
    it('a freed seat goes to the FIRST person, and is held for them', async () => {
      const shop = createShop(makeRepository());
      const { tier, zed } = await soldOut(shop);
      const a = await shop.waitlist.join('a', tier.id, { quantity: 1 });
      await shop.waitlist.join('b', tier.id, { quantity: 1 });
      await shop.waitlist.join('c', tier.id, { quantity: 1 });

      await shop.bookings.cancel('zed', zed.reference); // frees 2 seats

      const [offerA, offerB] = [await shop.repository.findWaitlistEntry(a.id), (await shop.waitlist.listMine('b'))[0]];
      assert.equal(offerA.status, 'offered');
      assert.equal(offerB.status, 'offered', 'two seats were freed, so B was offered one too');
      assert.equal((await shop.waitlist.listMine('c'))[0].status, 'waiting');
      assert.equal(await shop.sold(tier), 2, 'both seats are held for A and B, not for strangers');
    });

    it('a held seat cannot be booked by someone who was not in line', async () => {
      const shop = createShop(makeRepository());
      const { tier, zed } = await soldOut(shop);
      await shop.waitlist.join('a', tier.id, { quantity: 2 });
      await shop.bookings.cancel('zed', zed.reference);
      await assert.rejects(() => shop.bookings.book('sneaky', { tierId: tier.id, quantity: 1 }), { code: 'SOLD_OUT' });
    });

    it('A accepts: a pending booking appears and can be paid', async () => {
      const shop = createShop(makeRepository());
      const { tier, zed } = await soldOut(shop);
      const a = await shop.waitlist.join('a', tier.id, { quantity: 2 });
      await shop.bookings.cancel('zed', zed.reference);

      const booking = await shop.waitlist.accept('a', a.id);
      assert.equal(booking.status, 'pending');
      assert.equal(booking.quantity, 2);
      const paid = await shop.bookings.pay('a', booking.reference, { paymentToken: 'tok_success' });
      assert.equal(paid.status, 'paid');
      assert.equal(await shop.sold(tier), 2);
    });

    it('A does not answer in time: the seats pass to B', async () => {
      const shop = createShop(makeRepository(), { offerMinutes: 15 });
      const { tier, zed } = await soldOut(shop);
      const a = await shop.waitlist.join('a', tier.id, { quantity: 2 });
      const b = await shop.waitlist.join('b', tier.id, { quantity: 2 });
      await shop.bookings.cancel('zed', zed.reference);
      assert.equal((await shop.repository.findWaitlistEntry(b.id)).status, 'waiting');

      shop.clock.advance(16 * MINUTE);
      const report = await shop.runJob();

      assert.equal(report.expiredOffers, 1);
      assert.equal((await shop.repository.findWaitlistEntry(a.id)).status, 'expired');
      assert.equal((await shop.repository.findWaitlistEntry(b.id)).status, 'offered');
      assert.equal(await shop.sold(tier), 2, 'the seats were handed on, never left free');
    });

    it('an expired offer cannot be accepted: OFFER_EXPIRED, and B gets the seats', async () => {
      const shop = createShop(makeRepository(), { offerMinutes: 15 });
      const { tier, zed } = await soldOut(shop);
      const a = await shop.waitlist.join('a', tier.id, { quantity: 2 });
      const b = await shop.waitlist.join('b', tier.id, { quantity: 2 });
      await shop.bookings.cancel('zed', zed.reference);

      shop.clock.advance(20 * MINUTE); // the job has NOT run yet
      await assert.rejects(() => shop.waitlist.accept('a', a.id), { code: 'OFFER_EXPIRED' });
      assert.equal((await shop.repository.findWaitlistEntry(b.id)).status, 'offered');
      await assert.rejects(() => shop.waitlist.accept('a', a.id), { code: 'OFFER_EXPIRED' });
    });

    it("nobody can accept someone else's offer", async () => {
      const shop = createShop(makeRepository());
      const { tier, zed } = await soldOut(shop);
      const a = await shop.waitlist.join('a', tier.id, { quantity: 2 });
      await shop.bookings.cancel('zed', zed.reference);
      await assert.rejects(() => shop.waitlist.accept('mallory', a.id), { code: 'FORBIDDEN' });
    });

    it('accepting twice at the same moment makes one booking', async () => {
      const shop = createShop(makeRepository());
      const { tier, zed } = await soldOut(shop);
      const a = await shop.waitlist.join('a', tier.id, { quantity: 2 });
      await shop.bookings.cancel('zed', zed.reference);
      const results = await Promise.allSettled([shop.waitlist.accept('a', a.id), shop.waitlist.accept('a', a.id)]);
      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
      assert.equal((await shop.bookings.listMine('a')).length, 1);
      assert.equal(await shop.sold(tier), 2);
    });

    it('if the first person wants more seats than are free, nobody jumps the line', async () => {
      const shop = createShop(makeRepository());
      const tier = await shop.makeTier({ startsInDays: 10, capacity: 3 });
      const z1 = await shop.paidBooking('z1', tier, 2);
      await shop.paidBooking('z2', tier, 1);
      const big = await shop.waitlist.join('big', tier.id, { quantity: 3 });
      await shop.waitlist.join('small', tier.id, { quantity: 1 });
      await shop.bookings.cancel('z1', z1.reference); // frees only 2
      assert.equal((await shop.repository.findWaitlistEntry(big.id)).status, 'waiting');
      assert.equal((await shop.waitlist.listMine('small'))[0].status, 'waiting');
    });
  });
}

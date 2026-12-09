// S11 and S12: the waitlist, and offers of freed seats.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { HOLD_MINUTES, OFFER_MINUTES } from '../src/config.js';
import { createWorld, MINUTE_MS, REPOSITORIES } from './support/world.js';

const OFFER_MS = OFFER_MINUTES * MINUTE_MS;
const HOLD_MS = HOLD_MINUTES * MINUTE_MS;

// A tier with 2 seats, both booked (holder-2 has paid, so only holder-1's seat
// can be freed), and three people waiting in the order A, B, C.
async function soldOutWithQueue(makeRepository) {
  const world = await createWorld(makeRepository, { capacity: 2 });
  const holder1 = await world.book('holder-1');
  await world.bookAndPay('holder-2');
  const entries = {};
  for (const user of ['A', 'B', 'C']) entries[user] = await world.join(user);

  return {
    world,
    entries,
    freeSeat: () => world.bookingService.cancel('holder-1', holder1.reference),
    statusOf: async (user) => (await world.waitlistService.listMine(user))[0].status,
  };
}

for (const [name, makeRepository] of Object.entries(REPOSITORIES)) {
  describe(`S11: join the waitlist (${name} repository)`, () => {
    it('adds a person at the end of the line for a sold-out tier', async () => {
      const world = await createWorld(makeRepository, { capacity: 1 });
      await world.book('holder');

      const entry = await world.join('ada');

      assert.equal(entry.status, 'waiting');
      assert.equal(entry.quantity, 1);
      assert.equal(entry.userId, undefined);
    });

    it('rejects a tier that still has seats with NOT_SOLD_OUT', async () => {
      const world = await createWorld(makeRepository, { capacity: 3 });
      await world.book('holder', 2);

      await assert.rejects(world.join('ada', 1), { code: 'NOT_SOLD_OUT' });
      await assert.doesNotReject(world.join('ada', 2));
    });

    it('rejects joining twice with ALREADY_ON_WAITLIST', async () => {
      const world = await createWorld(makeRepository, { capacity: 1 });
      await world.book('holder');
      await world.join('ada');

      await assert.rejects(world.join('ada'), { code: 'ALREADY_ON_WAITLIST' });
    });

    it('rejects more tickets than the tier will ever have', async () => {
      const world = await createWorld(makeRepository, { capacity: 2 });
      await world.book('holder', 2);

      await assert.rejects(world.join('ada', 3), { code: 'VALIDATION' });
    });

    it('rejects an unknown tier and a draft event', async () => {
      const world = await createWorld(makeRepository, { capacity: 1 });
      await world.book('holder');

      await assert.rejects(world.waitlistService.join('ada', { tierId: 'nope', quantity: 1 }), { code: 'NOT_FOUND' });
      await world.repository.updateEvent({ ...world.event, status: 'draft' });
      await assert.rejects(world.join('ada'), { code: 'INVALID_STATE' });
    });

    it('lists only my own entries, with the tier and event', async () => {
      const world = await createWorld(makeRepository, { capacity: 1 });
      await world.book('holder');
      await world.join('ada');

      const mine = await world.waitlistService.listMine('ada');
      assert.equal(mine.length, 1);
      assert.equal(mine[0].tierName, 'General');
      assert.equal(mine[0].event.title, 'Lagos Tech Meetup');
      assert.deepEqual(await world.waitlistService.listMine('bayo'), []);
    });
  });

  describe(`S12: offers of freed seats (${name} repository)`, () => {
    it('offers a freed seat to the first person in line, not the others', async () => {
      const { world, statusOf, freeSeat } = await soldOutWithQueue(makeRepository);

      await freeSeat();

      assert.equal(await statusOf('A'), 'offered');
      assert.equal(await statusOf('B'), 'waiting');
      assert.equal(await statusOf('C'), 'waiting');
      const [offer] = await world.waitlistService.listMine('A');
      assert.equal(offer.offerExpiresAt, new Date(world.clock.now().getTime() + OFFER_MS).toISOString());
    });

    it('holds the offered seat so nobody else can book it', async () => {
      const { world, freeSeat } = await soldOutWithQueue(makeRepository);

      await freeSeat();

      assert.equal(await world.seatsSold(), 2);
      await assert.rejects(world.book('stranger'), { code: 'SOLD_OUT' });
    });

    it('passes the seat to the next person when the offer expires, and A can no longer accept', async () => {
      const { world, statusOf, freeSeat, entries } = await soldOutWithQueue(makeRepository);
      await freeSeat();

      world.clock.advance(OFFER_MS);
      assert.deepEqual(await world.maintenance.run(), { expiredBookings: 0, expiredOffers: 1 });

      assert.equal(await statusOf('A'), 'expired');
      assert.equal(await statusOf('B'), 'offered');
      assert.equal(await statusOf('C'), 'waiting');
      assert.equal(await world.seatsSold(), 2);
      await assert.rejects(world.waitlistService.accept('A', entries.A.id), { code: 'OFFER_EXPIRED' });
    });

    it('lets A accept until the moment the offer runs out', async () => {
      const { world, freeSeat, entries } = await soldOutWithQueue(makeRepository);
      await freeSeat();

      world.clock.advance(OFFER_MS - 1);

      await assert.doesNotReject(world.waitlistService.accept('A', entries.A.id));
    });

    it('rejects accepting at the moment the offer runs out, even before the job has run', async () => {
      const { world, freeSeat, entries } = await soldOutWithQueue(makeRepository);
      await freeSeat();

      world.clock.advance(OFFER_MS);

      await assert.rejects(world.waitlistService.accept('A', entries.A.id), { code: 'OFFER_EXPIRED' });
    });

    it('releases the seat for sale when the last person in line lets their offer expire', async () => {
      const world = await createWorld(makeRepository, { capacity: 1 });
      const holder = await world.book('holder');
      await world.join('A');
      await world.bookingService.cancel('holder', holder.reference);

      world.clock.advance(OFFER_MS);
      await world.maintenance.run();

      assert.equal(await world.seatsSold(), 0);
      await assert.doesNotReject(world.book('stranger'));
    });

    it('turns an accepted offer into an unpaid booking without charging anyone', async () => {
      const { world, freeSeat, entries, statusOf } = await soldOutWithQueue(makeRepository);
      await freeSeat();
      const chargesBefore = world.paymentGateway.chargeCount;

      const booking = await world.waitlistService.accept('A', entries.A.id);

      assert.equal(booking.status, 'pending');
      assert.equal(booking.quantity, 1);
      assert.equal(booking.holdExpiresAt, new Date(world.clock.now().getTime() + HOLD_MS).toISOString());
      assert.equal(world.paymentGateway.chargeCount, chargesBefore);
      assert.equal(await statusOf('A'), 'accepted');
      assert.equal(await world.seatsSold(), 2);
      assert.equal((await world.pay('A', booking.reference)).status, 'paid');
    });

    it('offers the seat to the next person when an accepted offer is never paid for', async () => {
      const { world, freeSeat, entries, statusOf } = await soldOutWithQueue(makeRepository);
      await freeSeat();
      const booking = await world.waitlistService.accept('A', entries.A.id);

      world.clock.advance(HOLD_MS);
      await world.maintenance.run();

      assert.equal((await world.bookingService.getBooking('A', booking.reference)).status, 'cancelled');
      assert.equal(await statusOf('B'), 'offered');
      assert.equal(await world.seatsSold(), 2);
    });

    it('offers the seat to the next person when an unpaid booking expires (S10 into S12)', async () => {
      const world = await createWorld(makeRepository, { capacity: 1 });
      await world.book('holder');
      const entry = await world.join('A');

      world.clock.advance(HOLD_MS);
      await world.maintenance.run();

      assert.equal((await world.waitlistService.listMine('A'))[0].status, 'offered');
      assert.equal((await world.waitlistService.listMine('A'))[0].id, entry.id);
    });

    it('does not let someone behind skip the line when the first person wants more seats than are free', async () => {
      const world = await createWorld(makeRepository, { capacity: 3 });
      const holders = [await world.book('h1', 1), await world.book('h2', 1), await world.book('h3', 1)];
      await world.join('A', 2);
      await world.join('B', 1);

      await world.bookingService.cancel('h1', holders[0].reference);
      assert.equal((await world.waitlistService.listMine('A'))[0].status, 'waiting');
      assert.equal((await world.waitlistService.listMine('B'))[0].status, 'waiting');
      assert.equal(await world.seatsSold(), 2);

      await world.bookingService.cancel('h2', holders[1].reference);
      assert.equal((await world.waitlistService.listMine('A'))[0].status, 'offered');
      assert.equal((await world.waitlistService.listMine('B'))[0].status, 'waiting');
    });

    it('rejects joining once a seat has been freed, because the seat can simply be booked', async () => {
      const world = await createWorld(makeRepository, { capacity: 1 });
      const holder = await world.book('holder');
      await world.bookingService.cancel('holder', holder.reference);

      await assert.rejects(world.join('A'), { code: 'NOT_SOLD_OUT' });
    });

    it('accepts an offer only for the person it was made to, and only once', async () => {
      const { world, freeSeat, entries } = await soldOutWithQueue(makeRepository);
      await freeSeat();

      await assert.rejects(world.waitlistService.accept('B', entries.A.id), { code: 'FORBIDDEN' });
      await assert.rejects(world.waitlistService.accept('B', entries.B.id), { code: 'INVALID_STATE' });
      await assert.rejects(world.waitlistService.accept('A', 'nope'), { code: 'NOT_FOUND' });

      await world.waitlistService.accept('A', entries.A.id);
      await assert.rejects(world.waitlistService.accept('A', entries.A.id), { code: 'INVALID_STATE' });
      assert.equal(await world.seatsSold(), 2);
    });
  });
}

// S10: unpaid bookings expire and give their seats back.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { HOLD_MINUTES } from '../src/config.js';
import { createWorld, MINUTE_MS, REPOSITORIES } from './support/world.js';

const HOLD_MS = HOLD_MINUTES * MINUTE_MS;

for (const [name, makeRepository] of Object.entries(REPOSITORIES)) {
  describe(`S10: unpaid bookings expire (${name} repository)`, () => {
    it('cancels a pending booking older than the hold time and releases its seats once', async () => {
      const world = await createWorld(makeRepository);
      await world.book('bayo', 3);
      const pending = await world.book('ada', 2);
      world.clock.advance(HOLD_MS + MINUTE_MS);

      assert.deepEqual(await world.maintenance.run(), { expiredBookings: 2, expiredOffers: 0 });
      const booking = await world.bookingService.getBooking('ada', pending.reference);
      assert.equal(booking.status, 'cancelled');
      assert.ok(booking.expiredAt);
      assert.equal(await world.seatsSold(), 0);

      assert.deepEqual(await world.maintenance.run(), { expiredBookings: 0, expiredOffers: 0 });
      assert.equal(await world.seatsSold(), 0);
    });

    it('expires a booking exactly at the hold time, and not a moment before', async () => {
      const world = await createWorld(makeRepository);
      await world.book('ada');

      world.clock.advance(HOLD_MS - 1);
      assert.equal((await world.maintenance.run()).expiredBookings, 0);
      assert.equal(await world.seatsSold(), 1);

      world.clock.advance(1);
      assert.equal((await world.maintenance.run()).expiredBookings, 1);
      assert.equal(await world.seatsSold(), 0);
    });

    it('rejects paying an expired booking with BOOKING_EXPIRED, whether or not the job has run', async () => {
      const world = await createWorld(makeRepository);
      const first = await world.book('ada');
      const second = await world.book('bayo');
      world.clock.advance(HOLD_MS);

      await assert.rejects(world.pay('ada', first.reference), { code: 'BOOKING_EXPIRED' });
      await world.maintenance.run();
      await assert.rejects(world.pay('bayo', second.reference), { code: 'BOOKING_EXPIRED' });
      assert.equal(world.paymentGateway.chargeCount, 0);
    });

    it('leaves a paid booking alone', async () => {
      const world = await createWorld(makeRepository);
      const paid = await world.bookAndPay('ada');
      world.clock.advance(HOLD_MS * 10);

      assert.equal((await world.maintenance.run()).expiredBookings, 0);

      assert.equal((await world.bookingService.getBooking('ada', paid.reference)).status, 'paid');
      assert.equal(await world.seatsSold(), 1);
    });

    it('shows when the hold ends on a pending booking only', async () => {
      const world = await createWorld(makeRepository);
      const pending = await world.book('ada');
      assert.equal(pending.holdExpiresAt, new Date(world.clock.now().getTime() + HOLD_MS).toISOString());

      const paid = await world.pay('ada', pending.reference);
      assert.equal(paid.holdExpiresAt, undefined);
    });

    it('refunds the card when the hold expires while the payment is being made', async () => {
      const world = await createWorld(makeRepository);
      const pending = await world.book('ada');
      const realCharge = world.paymentGateway.charge;
      world.paymentGateway.charge = async (request) => {
        const result = await realCharge(request);
        world.clock.advance(HOLD_MS);
        await world.maintenance.run();
        return result;
      };

      await assert.rejects(world.pay('ada', pending.reference), { code: 'INVALID_TRANSITION' });

      assert.equal((await world.bookingService.getBooking('ada', pending.reference)).status, 'cancelled');
      assert.equal(world.paymentGateway.refundCount, 1);
      assert.equal(await world.seatsSold(), 0);
    });
  });
}

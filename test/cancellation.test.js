// S09: cancel a booking and get a refund by the policy.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, DAY_MS, EVENT_STARTS_AT, REPOSITORIES } from './support/world.js';

const daysBeforeStart = (days) => Date.parse(EVENT_STARTS_AT) - days * DAY_MS;

for (const [name, makeRepository] of Object.entries(REPOSITORIES)) {
  describe(`S09: cancel and refund (${name} repository)`, () => {
    it('refunds 100% 10 days before the event and releases the seats once', async () => {
      const world = await createWorld(makeRepository);
      const paid = await world.bookAndPay('ada', 2);
      world.clock.set(daysBeforeStart(10));

      const cancelled = await world.bookingService.cancel('ada', paid.reference);

      assert.equal(cancelled.status, 'refunded');
      assert.equal(cancelled.refundCents, 1_000_000);
      assert.equal(world.paymentGateway.refundCount, 1);
      assert.equal(await world.seatsSold(), 0);
    });

    it('refunds 50% 3 days before the event', async () => {
      const world = await createWorld(makeRepository, { priceCents: 333 });
      const paid = await world.bookAndPay('ada');
      world.clock.set(daysBeforeStart(3));

      const cancelled = await world.bookingService.cancel('ada', paid.reference);

      assert.equal(cancelled.status, 'refunded');
      assert.equal(cancelled.refundCents, 166);
      assert.equal(await world.seatsSold(), 0);
    });

    it('refunds nothing 1 day before the event, but still releases the seats', async () => {
      const world = await createWorld(makeRepository);
      const paid = await world.bookAndPay('ada');
      world.clock.set(daysBeforeStart(1));

      const cancelled = await world.bookingService.cancel('ada', paid.reference);

      assert.equal(cancelled.status, 'cancelled');
      assert.equal(cancelled.refundCents, 0);
      assert.equal(world.paymentGateway.refundCount, 0);
      assert.equal(await world.seatsSold(), 0);
    });

    it('rejects a cancel once the event has started and leaves the booking paid', async () => {
      const world = await createWorld(makeRepository);
      const paid = await world.bookAndPay('ada');
      world.clock.set(daysBeforeStart(0));

      await assert.rejects(world.bookingService.cancel('ada', paid.reference), { code: 'EVENT_STARTED' });

      assert.equal((await world.bookingService.getBooking('ada', paid.reference)).status, 'paid');
      assert.equal(await world.seatsSold(), 1);
    });

    it('rejects cancelling twice and does not release the seats a second time', async () => {
      const world = await createWorld(makeRepository);
      await world.book('bayo', 3);
      const paid = await world.bookAndPay('ada', 2);
      world.clock.set(daysBeforeStart(10));
      await world.bookingService.cancel('ada', paid.reference);

      await assert.rejects(world.bookingService.cancel('ada', paid.reference), { code: 'INVALID_TRANSITION' });

      assert.equal(await world.seatsSold(), 3);
      assert.equal(world.paymentGateway.refundCount, 1);
    });

    it('releases the seats once when five cancels arrive at the same moment', async () => {
      const world = await createWorld(makeRepository);
      await world.book('bayo', 3);
      const paid = await world.bookAndPay('ada', 2);
      world.clock.set(daysBeforeStart(10));

      const results = await Promise.allSettled(
        Array.from({ length: 5 }, () => world.bookingService.cancel('ada', paid.reference)),
      );

      assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
      for (const result of results.filter((entry) => entry.status === 'rejected')) {
        assert.equal(result.reason.code, 'INVALID_TRANSITION');
      }
      assert.equal(await world.seatsSold(), 3);
      assert.equal(world.paymentGateway.refundCount, 1);
    });

    it('releases the seats once when an unpaid booking is cancelled twice at the same moment', async () => {
      const world = await createWorld(makeRepository);
      await world.book('bayo', 3);
      const pending = await world.book('ada', 2);

      const results = await Promise.allSettled([
        world.bookingService.cancel('ada', pending.reference),
        world.bookingService.cancel('ada', pending.reference),
      ]);

      assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
      assert.equal(await world.seatsSold(), 3);
    });

    it('keeps the booking paid and the seats taken when the refund fails, so it can be retried', async () => {
      const world = await createWorld(makeRepository);
      const paid = await world.bookAndPay('ada');
      world.clock.set(daysBeforeStart(10));
      const realRefund = world.paymentGateway.refund;
      world.paymentGateway.refund = async () => {
        throw new Error('gateway down');
      };

      await assert.rejects(world.bookingService.cancel('ada', paid.reference), /gateway down/);
      const afterFailure = await world.bookingService.getBooking('ada', paid.reference);
      assert.equal(afterFailure.status, 'paid');
      assert.equal(afterFailure.refundCents, undefined);
      assert.equal(await world.seatsSold(), 1);

      world.paymentGateway.refund = realRefund;
      assert.equal((await world.bookingService.cancel('ada', paid.reference)).status, 'refunded');
      assert.equal(await world.seatsSold(), 0);
    });

    it('cancels an unpaid booking without a refund', async () => {
      const world = await createWorld(makeRepository);
      const pending = await world.book('ada', 2);

      const cancelled = await world.bookingService.cancel('ada', pending.reference);

      assert.equal(cancelled.status, 'cancelled');
      assert.equal(world.paymentGateway.refundCount, 0);
      assert.equal(await world.seatsSold(), 0);
    });

    it("refuses to cancel someone else's booking", async () => {
      const world = await createWorld(makeRepository);
      const paid = await world.bookAndPay('ada');

      await assert.rejects(world.bookingService.cancel('bayo', paid.reference), { code: 'FORBIDDEN' });
      assert.equal(await world.seatsSold(), 1);
    });

    it('previews the refund before cancelling, matching what cancelling pays', async () => {
      const world = await createWorld(makeRepository);
      const paid = await world.bookAndPay('ada', 2);
      world.clock.set(daysBeforeStart(3));

      assert.deepEqual(await world.bookingService.previewRefund('ada', paid.reference), {
        percent: 50,
        refundCents: 500_000,
      });
      assert.equal((await world.bookingService.cancel('ada', paid.reference)).refundCents, 500_000);
    });

    it('previews no refund for an unpaid booking, and rejects a preview for a cancelled one', async () => {
      const world = await createWorld(makeRepository);
      const pending = await world.book('ada');

      assert.deepEqual(await world.bookingService.previewRefund('ada', pending.reference), { percent: 0, refundCents: 0 });
      await world.bookingService.cancel('ada', pending.reference);
      await assert.rejects(world.bookingService.previewRefund('ada', pending.reference), { code: 'INVALID_TRANSITION' });
    });
  });
}

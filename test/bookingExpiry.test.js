
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { createMemoryRepository } from '../src/repositories/memory.js';
import { createClock } from '../src/lib/clock.js';
import { BOOKING_HOLD_MS } from '../src/config.js';
import {
  createBooking,
  payBooking,
} from '../src/services/bookingService.js';
import { runMaintenance } from '../src/jobs/maintenance.js';

async function createBookingFixture() {
  const repository = createMemoryRepository();

  let currentTime = new Date('2026-01-01T10:00:00.000Z');
  const clock = createClock(() => currentTime);

  const eventId = randomUUID();
  const tierId = randomUUID();
  const userId = randomUUID();

  await repository.createEvent({
    id: eventId,
    title: 'Booking Expiry Test Event',
    status: 'published',
  });

  await repository.createTier({
    id: tierId,
    eventId,
    name: 'Regular',
    priceCents: 5000,
    capacity: 10,
    sold: 0,
  });

  function advanceTime(milliseconds) {
    currentTime = new Date(currentTime.getTime() + milliseconds);
  }

  return {
    repository,
    clock,
    tierId,
    userId,
    advanceTime,
  };
}

test('expires pending bookings after the booking hold duration', async () => {
  const fixture = await createBookingFixture();
  const { repository, clock, tierId, userId, advanceTime } = fixture;

  const booking = await createBooking(
    repository,
    tierId,
    userId,
    2,
    clock
  );

  advanceTime(BOOKING_HOLD_MS + 1);

  const result = await runMaintenance(repository, clock);

  const expiredBooking = await repository.getBookingByReference(
    booking.reference
  );

  const tier = await repository.getTierById(tierId);

  assert.equal(result.expiredBookings, 1);
  assert.equal(expiredBooking.status, 'cancelled');
  assert.ok(expiredBooking.expiredAt);
  assert.equal(tier.sold, 0);
});

test('does not release seats more than once for an expired booking', async () => {
  const fixture = await createBookingFixture();
  const { repository, clock, tierId, userId, advanceTime } = fixture;

  await createBooking(repository, tierId, userId, 2, clock);

  advanceTime(BOOKING_HOLD_MS + 1);

  const firstRun = await runMaintenance(repository, clock);
  const secondRun = await runMaintenance(repository, clock);

  const tier = await repository.getTierById(tierId);

  assert.equal(firstRun.expiredBookings, 1);
  assert.equal(secondRun.expiredBookings, 0);
  assert.equal(tier.sold, 0);
});

test('rejects payment for an expired booking with BOOKING_EXPIRED', async () => {
  const fixture = await createBookingFixture();
  const { repository, clock, tierId, userId, advanceTime } = fixture;

  const booking = await createBooking(
    repository,
    tierId,
    userId,
    1,
    clock
  );

  advanceTime(BOOKING_HOLD_MS + 1);

  let gatewayCalled = false;

  const paymentGateway = {
    async charge() {
      gatewayCalled = true;
      return { success: true };
    },
  };

  await assert.rejects(
    payBooking(
      repository,
      booking.reference,
      userId,
      paymentGateway,
      {},
      clock
    ),
    (error) => {
      assert.equal(error.code, 'BOOKING_EXPIRED');
      return true;
    }
  );

  const expiredBooking = await repository.getBookingByReference(
    booking.reference
  );

  const tier = await repository.getTierById(tierId);

  assert.equal(gatewayCalled, false);
  assert.equal(expiredBooking.status, 'cancelled');
  assert.ok(expiredBooking.expiredAt);
  assert.equal(tier.sold, 0);
});

test('does not expire paid bookings', async () => {
  const fixture = await createBookingFixture();
  const { repository, clock, tierId, userId, advanceTime } = fixture;

  const booking = await createBooking(
    repository,
    tierId,
    userId,
    2,
    clock
  );

  await repository.updateBooking(booking.reference, {
    status: 'paid',
    paidAt: clock.now().toISOString(),
  });

  advanceTime(BOOKING_HOLD_MS + 1);

  const result = await runMaintenance(repository, clock);

  const paidBooking = await repository.getBookingByReference(
    booking.reference
  );

  const tier = await repository.getTierById(tierId);

  assert.equal(result.expiredBookings, 0);
  assert.equal(paidBooking.status, 'paid');
  assert.equal(paidBooking.expiredAt, undefined);
  assert.equal(tier.sold, 2);
});

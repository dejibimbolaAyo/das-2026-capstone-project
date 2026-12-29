import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  listEvents,
  getEvent,
  createBooking,
  pay,
} from '../public/js/api.js';

describe('Build 6 mock frontend API', () => {
  describe('listEvents', () => {
    it('returns published events only', async () => {
      const result = await listEvents();

      assert.ok(result.events.length > 0);
      assert.ok(result.events.every((event) => event.status === 'published'));
    });

    it('searches event titles and venues without case sensitivity', async () => {
      const result = await listEvents({ q: 'LANDMARK' });

      assert.deepEqual(
        result.events.map((event) => event.title),
        ['Lagos Tech Meetup'],
      );
    });

    it('filters events by city', async () => {
      const result = await listEvents({ city: 'lagos' });

      assert.ok(result.events.every((event) => event.city === 'Lagos'));
    });

    it('filters by maximum ticket price', async () => {
      const result = await listEvents({ maxPriceCents: 500000 });

      assert.ok(result.events.every(
        (event) => Math.min(...event.tiers.map((tier) => tier.priceCents)) <= 500000,
      ));
    });

    it('can hide sold-out events', async () => {
      const result = await listEvents({ onlyAvailable: true });

      assert.ok(result.events.every(
        (event) => event.tiers.some((tier) => tier.seatsLeft > 0),
      ));
    });

    it('rejects an unknown sort option', async () => {
      await assert.rejects(
        listEvents({ sort: 'unknown' }),
        { code: 'VALIDATION', status: 400 },
      );
    });

    it('does not mutate the original event data when sorting', async () => {
      const before = (await listEvents()).events.map((event) => event.id);

      await listEvents({ sort: 'price' });

      const after = (await listEvents()).events.map((event) => event.id);

      assert.deepEqual(after, before);
    });
  });

  describe('getEvent', () => {
    it('returns an event with its ticket tiers', async () => {
      const event = await getEvent('evt-lagos-tech');

      assert.equal(event.title, 'Lagos Tech Meetup');
      assert.ok(Array.isArray(event.tiers));
      assert.ok(event.tiers.length > 0);
    });

    it('returns NOT_FOUND for an unknown event', async () => {
      await assert.rejects(
        getEvent('unknown-event'),
        { code: 'NOT_FOUND', status: 404 },
      );
    });
  });

  describe('createBooking', () => {
    it('creates a pending booking with the correct amount', async () => {
      const booking = await createBooking({
        tierId: 'tier-lagos-general',
        quantity: 2,
      });

      assert.equal(booking.status, 'pending');
      assert.equal(booking.quantity, 2);
      assert.equal(booking.amountCents, 1000000);
      assert.ok(booking.holdUntil);
    });

    it('rejects quantities outside the allowed range', async () => {
      for (const quantity of [0, -1, 1.5, 11]) {
        await assert.rejects(
          createBooking({ tierId: 'tier-lagos-general', quantity }),
          { code: 'VALIDATION', status: 400 },
        );
      }
    });

    it('rejects booking more tickets than are available', async () => {
      await assert.rejects(
        createBooking({
          tierId: 'tier-lagos-vip',
          quantity: 1,
        }),
        { code: 'SOLD_OUT', status: 409 },
      );
    });

    it('reduces available seats after a booking', async () => {
      const before = await getEvent('evt-abuja-jazz');

      await createBooking({
        tierId: 'tier-jazz-standard',
        quantity: 1,
      });

      const after = await getEvent('evt-abuja-jazz');

      assert.equal(
        after.tiers[0].seatsLeft,
        before.tiers[0].seatsLeft - 1,
      );
    });
  });

  describe('pay', () => {
    it('successfully pays for a pending booking', async () => {
      const booking = await createBooking({
        tierId: 'tier-comedy-regular',
        quantity: 1,
      });

      const result = await pay(booking.reference, 'tok_success');

      assert.equal(result.status, 'paid');
      assert.equal(result.reference, booking.reference);
    });

    it('declines an invalid payment but allows a retry', async () => {
      const booking = await createBooking({
        tierId: 'tier-jazz-standard',
        quantity: 1,
      });

      await assert.rejects(
        pay(booking.reference, 'tok_declined'),
        { code: 'PAYMENT_DECLINED', status: 402 },
      );

      const retry = await pay(booking.reference, 'tok_success');

      assert.equal(retry.status, 'paid');
    });

    it('rejects payment for an unknown booking', async () => {
      await assert.rejects(
        pay('UNKNOWN-BOOKING', 'tok_success'),
        { code: 'NOT_FOUND', status: 404 },
      );
    });

    it('rejects paying an already-paid booking', async () => {
      const booking = await createBooking({
        tierId: 'tier-comedy-regular',
        quantity: 1,
      });

      await pay(booking.reference, 'tok_success');

      await assert.rejects(
        pay(booking.reference, 'tok_success'),
        { code: 'INVALID_TRANSITION', status: 409 },
      );
    });
  });
});
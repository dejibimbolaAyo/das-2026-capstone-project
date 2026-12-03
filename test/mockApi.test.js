
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

// Load a fresh copy of the mock API for each test.
// This prevents bookings and seat changes from leaking between tests.
let instance = 0;

async function freshApi() {
  return import(`../public/js/api.js?test=${++instance}`);
}

// Check that an API operation fails with the expected status and error code.
async function expectError(operation, status, code) {
  await assert.rejects(operation, (error) => {
    assert.equal(error.status, status);
    assert.equal(error.code, code);
    return true;
  });
}

describe('Build 6 frontend mock API', () => {
  describe('listEvents', () => {
    it('returns published events', async () => {
      const api = await freshApi();
      const { events } = await api.listEvents();

      assert.ok(events.length > 0);
      assert.ok(events.every((event) => event.status === 'published'));
    });

    it('searches event titles and venues without case sensitivity', async () => {
      const api = await freshApi();
      const { events } = await api.listEvents({ q: 'JAZZ' });

      assert.deepEqual(events.map((event) => event.title), [
        'Abuja Jazz Night',
      ]);
    });

    it('filters by city without case sensitivity', async () => {
      const api = await freshApi();
      const { events } = await api.listEvents({ city: 'lagos' });

      assert.ok(events.length > 0);
      assert.ok(events.every((event) => event.city === 'Lagos'));
    });

    it('filters events from a selected date', async () => {
      const api = await freshApi();
      const { events } = await api.listEvents({ from: '2026-12-12' });

      assert.ok(events.every(
        (event) => new Date(event.startsAt) >= new Date('2026-12-12')
      ));
    });

    it('includes the whole day when filtering up to a date', async () => {
      const api = await freshApi();
      const { events } = await api.listEvents({ to: '2026-12-05' });

      assert.deepEqual(events.map((event) => event.title), [
        'Lagos Tech Meetup',
      ]);
    });

    it('filters by maximum ticket price and sorts cheapest first', async () => {
      const api = await freshApi();
      const { events } = await api.listEvents({
        maxPriceCents: 800000,
        sort: 'price',
      });

      assert.deepEqual(events.map((event) => event.title), [
        'Ibadan Food Fair',
        'Lagos Tech Meetup',
        'Abuja Jazz Night',
      ]);
    });

    it('sorts events by date, keeping same-day events in title order', async () => {
      const api = await freshApi();
      const { events } = await api.listEvents({ sort: 'date' });

      assert.deepEqual(events.map((event) => event.title), [
        'Lagos Tech Meetup',
        'Abuja Jazz Night',
        'Ibadan Food Fair',
        'Lagos Comedy Night',
        'Sold Out Live Concert',
      ]);
    });

    it('sorts events by available seats, highest first', async () => {
      const api = await freshApi();
      const { events } = await api.listEvents({ sort: 'availability' });

      const availableSeats = events.map((event) =>
        event.tiers.reduce((sum, tier) => sum + tier.seatsLeft, 0)
      );

      assert.deepEqual(
        availableSeats,
        [...availableSeats].sort((a, b) => b - a)
      );
    });

    it('rejects an unknown sort option', async () => {
      const api = await freshApi();

      await expectError(
        api.listEvents({ sort: 'random' }),
        400,
        'VALIDATION'
      );
    });

    it('rejects a negative or fractional maximum price', async () => {
      const api = await freshApi();

      await expectError(
        api.listEvents({ maxPriceCents: -100 }),
        400,
        'VALIDATION'
      );

      await expectError(
        api.listEvents({ maxPriceCents: 100.5 }),
        400,
        'VALIDATION'
      );
    });

    it('rejects an impossible calendar date', async () => {
      const api = await freshApi();

      await expectError(
        api.listEvents({ from: '2026-02-30' }),
        400,
        'VALIDATION'
      );
    });
  });

  describe('getEvent', () => {
    it('returns an event by its ID', async () => {
      const api = await freshApi();
      const event = await api.getEvent('evt-lagos-tech');

      assert.equal(event.title, 'Lagos Tech Meetup');
      assert.equal(event.city, 'Lagos');
    });

    it('returns NOT_FOUND for an unknown event', async () => {
      const api = await freshApi();

      await expectError(
        api.getEvent('missing-event'),
        404,
        'NOT_FOUND'
      );
    });
  });

  describe('createBooking', () => {
    it('creates a pending booking and reduces available seats', async () => {
      const api = await freshApi();
      const booking = await api.createBooking({
        tierId: 'tier-lagos-general',
        quantity: 2,
      });

      assert.equal(booking.status, 'pending');
      assert.equal(booking.quantity, 2);
      assert.equal(booking.amountCents, 1000000);
      assert.match(booking.reference, /^BK-\d{4}$/);

      const event = await api.getEvent('evt-lagos-tech');
      const tier = event.tiers.find(
        (item) => item.id === 'tier-lagos-general'
      );

      assert.equal(tier.seatsLeft, 58);
    });

    it('rejects an unknown ticket tier', async () => {
      const api = await freshApi();

      await expectError(
        api.createBooking({
          tierId: 'tier-pharcyde-ga',
          quantity: 1,
        }),
        404,
        'NOT_FOUND'
      );
    });

    it('rejects invalid booking quantities', async () => {
      const api = await freshApi();

      for (const quantity of [0, -1, 1.5, 11, '2']) {
        await expectError(
          api.createBooking({
            tierId: 'tier-lagos-general',
            quantity,
          }),
          400,
          'VALIDATION'
        );
      }
    });

    it('rejects a booking that exceeds the remaining seats', async () => {
      const api = await freshApi();

      await expectError(
        api.createBooking({
          tierId: 'tier-comedy-regular',
          quantity: 3,
        }),
        409,
        'SOLD_OUT'
      );
    });
  });

  describe('pay', () => {
    it('successfully pays for a pending booking', async () => {
      const api = await freshApi();

      const booking = await api.createBooking({
        tierId: 'tier-lagos-general',
        quantity: 1,
      });

      const paid = await api.pay(booking.reference, 'tok_success');

      assert.equal(paid.status, 'paid');
      assert.equal(paid.reference, booking.reference);
    });

    it('keeps a booking pending after a declined payment and allows retry', async () => {
      const api = await freshApi();

      const booking = await api.createBooking({
        tierId: 'tier-lagos-general',
        quantity: 1,
      });

      await expectError(
        api.pay(booking.reference, 'tok_declined'),
        402,
        'PAYMENT_DECLINED'
      );

      const paid = await api.pay(booking.reference, 'tok_success');

      assert.equal(paid.status, 'paid');
      assert.equal(paid.reference, booking.reference);
    });

    it('rejects a second payment for an already-paid booking', async () => {
      const api = await freshApi();

      const booking = await api.createBooking({
        tierId: 'tier-lagos-general',
        quantity: 1,
      });

      await api.pay(booking.reference, 'tok_success');

      await expectError(
        api.pay(booking.reference, 'tok_success'),
        409,
        'INVALID_TRANSITION'
      );
    });

    it('rejects payment for an unknown booking', async () => {
      const api = await freshApi();

      await expectError(
        api.pay('BK-9999', 'tok_success'),
        404,
        'NOT_FOUND'
      );
    });
  });
});

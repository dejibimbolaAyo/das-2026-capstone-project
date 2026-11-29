
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSQLiteRepository } from '../src/repositories/sqlite.js';
import { database } from '../src/db/database.js';

test('SQLite repository creates and retrieves an event', async () => {
  const repository = createSQLiteRepository();

  const event = {
    id: `sqlite-test-${Date.now()}`,
    title: 'SQLite Test Event',
    status: 'draft',
  };

  try {
    // Save the event
    await repository.createEvent(event);

    // Retrieve the event
    const retrievedEvent = await repository.getEventById(event.id);

    // Confirm the saved event matches the original
    assert.deepEqual(retrievedEvent, event);
  } finally {
    // Clean up the test record
    database.prepare('DELETE FROM events WHERE id = ?').run(event.id);
  }
});

test('SQLite atomically creates a booking and updates ticket inventory', async () => {
  const repository = createSQLiteRepository();

  const event = {
    id: `sqlite-event-${Date.now()}`,
    title: 'Booking Test Event',
    status: 'published',
  };

  const tier = {
    id: `sqlite-tier-${Date.now()}`,
    eventId: event.id,
    name: 'Regular',
    priceCents: 5000,
    capacity: 10,
    sold: 0,
  };

  const booking = {
    id: `sqlite-booking-${Date.now()}`,
    reference: `SQLITE-${Date.now()}`,
    userId: 'user-test',
    tierId: tier.id,
    quantity: 2,
    amountCents: 10000,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };

  try {
    await repository.createEvent(event);
    await repository.createTier(tier);

    await repository.createBookingAtomically(
      tier.id,
      booking.userId,
      booking.quantity,
      booking
    );

    const savedTier = await repository.getTierById(tier.id);
    const savedBooking = await repository.getBookingByReference(
      booking.reference
    );

    assert.equal(savedTier.sold, 2);
    assert.deepEqual(savedBooking, booking);
  } finally {
    database.prepare('DELETE FROM bookings WHERE reference = ?').run(booking.reference);
    database.prepare('DELETE FROM tiers WHERE id = ?').run(tier.id);
    database.prepare('DELETE FROM events WHERE id = ?').run(event.id);
  }
});

test('SQLite persists booking payment updates', async () => {
  const repository = createSQLiteRepository();

  const event = {
    id: `payment-event-${Date.now()}`,
    title: 'Payment Test Event',
    status: 'published',
  };

  const tier = {
    id: `payment-tier-${Date.now()}`,
    eventId: event.id,
    name: 'Regular',
    priceCents: 5000,
    capacity: 10,
    sold: 1,
  };

  const booking = {
    id: `payment-booking-${Date.now()}`,
    reference: `PAYMENT-${Date.now()}`,
    userId: 'user-test',
    tierId: tier.id,
    quantity: 1,
    amountCents: 5000,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };

  try {
    await repository.createEvent(event);
    await repository.createTier(tier);
    await repository.createBooking(booking);

    await repository.updateBooking(booking.reference, {
      status: 'paid',
    });

    const savedBooking = await repository.getBookingByReference(
      booking.reference
    );

    assert.equal(savedBooking.status, 'paid');
    assert.equal(savedBooking.userId, booking.userId);
  } finally {
    database.prepare('DELETE FROM bookings WHERE reference = ?').run(booking.reference);
    database.prepare('DELETE FROM tiers WHERE id = ?').run(tier.id);
    database.prepare('DELETE FROM events WHERE id = ?').run(event.id);
  }
});

test('SQLite atomically cancels a booking and restores ticket inventory', async () => {
  const repository = createSQLiteRepository();

  const event = {
    id: `cancel-event-${Date.now()}`,
    title: 'Cancellation Test Event',
    status: 'published',
  };

  const tier = {
    id: `cancel-tier-${Date.now()}`,
    eventId: event.id,
    name: 'Regular',
    priceCents: 5000,
    capacity: 10,
    sold: 2,
  };

  const booking = {
    id: `cancel-booking-${Date.now()}`,
    reference: `CANCEL-${Date.now()}`,
    userId: 'user-test',
    tierId: tier.id,
    quantity: 2,
    amountCents: 10000,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };

  try {
    await repository.createEvent(event);
    await repository.createTier(tier);
    await repository.createBooking(booking);

    const cancelledBooking =
      await repository.cancelBookingAtomically(booking.reference);

    const savedTier = await repository.getTierById(tier.id);
    const savedBooking = await repository.getBookingByReference(
      booking.reference
    );

    assert.equal(cancelledBooking.status, 'cancelled');
    assert.equal(savedBooking.status, 'cancelled');
    assert.equal(savedTier.sold, 0);
  } finally {
    database.prepare('DELETE FROM bookings WHERE reference = ?').run(booking.reference);
    database.prepare('DELETE FROM tiers WHERE id = ?').run(tier.id);
    database.prepare('DELETE FROM events WHERE id = ?').run(event.id);
  }
});
test('SQLite does not cancel the same booking twice', async () => {
  const repository = createSQLiteRepository();

  const event = {
    id: `duplicate-event-${Date.now()}`,
    title: 'Duplicate Cancellation Test',
    status: 'published',
  };

  const tier = {
    id: `duplicate-tier-${Date.now()}`,
    eventId: event.id,
    name: 'Regular',
    priceCents: 5000,
    capacity: 10,
    sold: 2,
  };

  const booking = {
    id: `duplicate-booking-${Date.now()}`,
    reference: `DUPLICATE-${Date.now()}`,
    userId: 'user-test',
    tierId: tier.id,
    quantity: 2,
    amountCents: 10000,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };

  try {
    await repository.createEvent(event);
    await repository.createTier(tier);
    await repository.createBooking(booking);

    await repository.cancelBookingAtomically(booking.reference);

    await assert.rejects(
      repository.cancelBookingAtomically(booking.reference)
    );

    const savedTier = await repository.getTierById(tier.id);

    assert.equal(savedTier.sold, 0);
  } finally {
    database.prepare('DELETE FROM bookings WHERE reference = ?').run(booking.reference);
    database.prepare('DELETE FROM tiers WHERE id = ?').run(tier.id);
    database.prepare('DELETE FROM events WHERE id = ?').run(event.id);
  }
});
test('SQLite rolls back ticket inventory when booking creation fails', async () => {
  const repository = createSQLiteRepository();

  const event = {
    id: `rollback-event-${Date.now()}`,
    title: 'Rollback Test Event',
    status: 'published',
  };

  const tier = {
    id: `rollback-tier-${Date.now()}`,
    eventId: event.id,
    name: 'Regular',
    priceCents: 5000,
    capacity: 10,
    sold: 0,
  };

  const booking = {
    id: `rollback-booking-${Date.now()}`,
    reference: `ROLLBACK-${Date.now()}`,
    userId: 'user-test',
    tierId: tier.id,
    quantity: 2,
    amountCents: 10000,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };

  try {
    await repository.createEvent(event);
    await repository.createTier(tier);

    // First booking should succeed.
    await repository.createBookingAtomically(
      tier.id,
      booking.userId,
      booking.quantity,
      booking
    );

    // Second booking uses the same reference, so it should fail.
    await assert.rejects(
      repository.createBookingAtomically(
        tier.id,
        booking.userId,
        booking.quantity,
        booking
      )
    );

    const savedTier = await repository.getTierById(tier.id);

    // Inventory should still show only the first booking.
    assert.equal(savedTier.sold, 2);
  } finally {
    database.prepare('DELETE FROM bookings WHERE reference = ?').run(booking.reference);
    database.prepare('DELETE FROM tiers WHERE id = ?').run(tier.id);
    database.prepare('DELETE FROM events WHERE id = ?').run(event.id);
  }
});
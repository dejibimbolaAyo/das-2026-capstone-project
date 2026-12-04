// Build 5: the SQLite repository and the constraints in src/db/schema.sql.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../src/db/connection.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createEventService } from '../src/services/eventService.js';

function services(repository) {
  return {
    events: createEventService({ repository }),
    bookings: createBookingService({ repository, paymentGateway: createMockPaymentGateway() }),
  };
}

async function publishedTier(events, tier = {}) {
  const event = await events.createEvent('org-1', { title: 'Lagos Tech Meetup', city: 'Lagos', startsAt: '2026-12-05T17:00:00Z' });
  const added = await events.addTier('org-1', event.id, { name: 'General', priceCents: 500000, capacity: 5, ...tier });
  await events.publishEvent('org-1', event.id);
  return { event, tier: added };
}

describe('SQLite repository', () => {

  it('keeps its data after the database is closed and opened again (a server restart)', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'ticketing-'));
    const path = join(directory, 'ticketing.db');

    let first;
    let second;

    try {
      first = createSqliteRepository({ path });
      const { events, bookings } = services(first);
      const { event, tier } = await publishedTier(events);

      const booking = await bookings.book('ada', {
        tierId: tier.id,
        quantity: 2,
      });

      await bookings.pay('ada', booking.reference, {
        paymentToken: 'tok_success',
      });

      first.close();

      second = createSqliteRepository({ path });
      const again = services(second);
      const view = await again.events.getEvent('someone', event.id);

      assert.equal(view.title, 'Lagos Tech Meetup');
      assert.equal(view.tiers[0].seatsLeft, 3);

      const saved = await again.bookings.getBooking('ada', booking.reference);

      assert.equal(saved.status, 'paid');
      assert.equal(saved.quantity, 2);
    } finally {
      if (second) second.close();
      if (first) first.close();

      rmSync(directory, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 100,
      });
    }
  });

  it('returns records shaped like the in-memory repository, without empty fields', async () => {
    const repository = createSqliteRepository();
    const { events, bookings } = services(repository);
    const { tier } = await publishedTier(events);
    const booking = await bookings.book('ada', { tierId: tier.id, quantity: 1 });
    const stored = await repository.findBookingByReference(booking.reference);
    assert.deepEqual(Object.keys(stored).sort(), [
      'amountCents', 'createdAt', 'eventId', 'id', 'quantity', 'reference', 'status', 'tierId', 'userId',
    ]);
    assert.equal(await repository.findTier('missing'), undefined);
    repository.close();
  });

  it('treats a value that looks like SQL as plain text (placeholders, not string joining)', async () => {
    const repository = createSqliteRepository();
    const { events } = services(repository);
    const title = "Robert'); DROP TABLE events; --";
    const created = await events.createEvent('org-1', { title, city: 'Lagos', startsAt: '2026-12-05T17:00:00Z' });
    assert.equal((await repository.findEvent(created.id)).title, title);
    assert.equal(await repository.findEvent("' OR '1'='1"), undefined);
    assert.equal((await repository.listEvents()).length, 1);
    repository.close();
  });

  it('reserveSeats takes seats only while there is room, and releaseSeats gives them back', async () => {
    const repository = createSqliteRepository();
    const { events } = services(repository);
    const { tier } = await publishedTier(events, { capacity: 3 });
    assert.equal(await repository.reserveSeats(tier.id, 2), true);
    assert.equal(await repository.reserveSeats(tier.id, 2), false);
    assert.equal(await repository.reserveSeats(tier.id, 1), true);
    assert.equal((await repository.findTier(tier.id)).sold, 3);
    assert.equal(await repository.releaseSeats(tier.id, 3), true);
    assert.equal(await repository.releaseSeats(tier.id, 1), false); // never below 0
    assert.equal((await repository.findTier(tier.id)).sold, 0);
    repository.close();
  });

    it('transitions a booking and releases its seats exactly once', async () => {
    const repository = createSqliteRepository();
    const { events, bookings } = services(repository);
    const { tier } = await publishedTier(events, { capacity: 3 });

    const booking = await bookings.book('ada', {
      tierId: tier.id,
      quantity: 2,
    });

    const cancelled = {
      ...booking,
      status: 'cancelled',
      cancelledAt: new Date().toISOString(),
    };

    const first = await repository.transitionBookingAndReleaseSeats(
      cancelled,
      'pending',
    );

    assert.equal(first.status, 'cancelled');
    assert.equal((await repository.findTier(tier.id)).sold, 0);

    const second = await repository.transitionBookingAndReleaseSeats(
      cancelled,
      'pending',
    );

    assert.equal(second, false);
    assert.equal((await repository.findTier(tier.id)).sold, 0);

    repository.close();
  });

    it('offers seats in FIFO order, passes expired offers to the next person, and accepts the next offer', async () => {
    const repository = createSqliteRepository();

    try {
      const { events } = services(repository);
      const { event, tier } = await publishedTier(events, { capacity: 2 });

      // Fill the tier so both attendees must join the waitlist.
      assert.equal(await repository.reserveSeats(tier.id, 2), true);

      const firstEntry = {
        id: 'entry-ada',
        tierId: tier.id,
        userId: 'ada',
        quantity: 1,
        status: 'waiting',
        createdAt: '2026-12-04T10:00:00.000Z',
      };

      const secondEntry = {
        id: 'entry-tobi',
        tierId: tier.id,
        userId: 'tobi',
        quantity: 1,
        status: 'waiting',
        createdAt: '2026-12-04T10:01:00.000Z',
      };

      await repository.insertWaitlistEntry(firstEntry);
      await repository.insertWaitlistEntry(secondEntry);

      // One seat becomes available.
      assert.equal(await repository.releaseSeats(tier.id, 1), true);

      const firstOffer = await repository.offerNextWaitlistEntry(tier.id, {
        id: 'offer-ada',
        createdAt: '2026-12-04T10:02:00.000Z',
        expiresAt: '2026-12-04T10:07:00.000Z',
      });

      assert.equal(firstOffer.entry.userId, 'ada');
      assert.equal(firstOffer.offer.status, 'active');
      assert.equal((await repository.findTier(tier.id)).sold, 2);

      // Ada's offer expires. The reserved seat is released exactly once.
      const expiredTierId = await repository.expireWaitlistOffer(
        'offer-ada',
        new Date('2026-12-04T10:08:00.000Z'),
      );

      assert.equal(expiredTierId, tier.id);
      assert.equal((await repository.findTier(tier.id)).sold, 1);

      assert.equal(
        await repository.expireWaitlistOffer(
          'offer-ada',
          new Date('2026-12-04T10:09:00.000Z'),
        ),
        false,
      );

      assert.equal((await repository.findTier(tier.id)).sold, 1);

      // The next offer goes to Tobi.
      const secondOffer = await repository.offerNextWaitlistEntry(tier.id, {
        id: 'offer-tobi',
        createdAt: '2026-12-04T10:10:00.000Z',
        expiresAt: '2026-12-04T10:15:00.000Z',
      });

      assert.equal(secondOffer.entry.userId, 'tobi');

      // Tobi accepts. This creates a pending booking without reserving
      // the same seat a second time.
      const booking = {
        id: 'booking-tobi',
        reference: 'TOBI1234',
        userId: 'tobi',
        eventId: event.id,
        tierId: tier.id,
        quantity: 1,
        amountCents: tier.priceCents,
        status: 'pending',
        createdAt: '2026-12-04T10:11:00.000Z',
      };

      const accepted = await repository.acceptWaitlistOffer(
        'offer-tobi',
        'tobi',
        booking,
        new Date('2026-12-04T10:11:00.000Z'),
      );

      assert.equal(accepted.reference, 'TOBI1234');
      assert.equal(accepted.status, 'pending');
      assert.equal((await repository.findTier(tier.id)).sold, 2);

      const savedBooking = await repository.findBookingByReference('TOBI1234');
      assert.equal(savedBooking.userId, 'tobi');

    } finally {
      repository.close();
    }
  });
});

describe('database constraints', () => {
  function seededDatabase() {
    const db = openDatabase();
    db.prepare('INSERT INTO users (id) VALUES (?)').run('org-1');
    db.prepare(
      "INSERT INTO events (id, organizer_id, title, city, starts_at) VALUES ('e1', 'org-1', 'T', 'Lagos', '2026-12-05')",
    ).run();
    db.prepare(
      "INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity) VALUES ('t1', 'e1', 'General', 100, 2)",
    ).run();
    return db;
  }

  it('CHECK refuses to store more seats sold than the capacity, or fewer than 0', () => {
    const db = seededDatabase();
    assert.throws(() => db.prepare("UPDATE ticket_tiers SET sold = 3 WHERE id = 't1'").run(), /CHECK constraint failed/);
    assert.throws(() => db.prepare("UPDATE ticket_tiers SET sold = -1 WHERE id = 't1'").run(), /CHECK constraint failed/);
    db.close();
  });

  it('CHECK refuses money that is not whole cents, and unknown statuses', () => {
    const db = seededDatabase();
    assert.throws(
      () => db.prepare("INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity) VALUES ('t2', 'e1', 'X', 9.99, 1)").run(),
      /CHECK constraint failed/,
    );
    assert.throws(() => db.prepare("UPDATE events SET status = 'archived' WHERE id = 'e1'").run(), /CHECK constraint failed/);
    db.close();
  });

  it('FOREIGN KEY refuses a booking for a tier that does not exist', () => {
    const db = seededDatabase();
    db.prepare('INSERT INTO users (id) VALUES (?)').run('ada');
    assert.throws(
      () =>
        db
          .prepare(
            `INSERT INTO bookings (id, reference, user_id, event_id, tier_id, quantity, amount_cents, status, created_at)
             VALUES ('b1', 'ABCDEFGH', 'ada', 'e1', 'no-such-tier', 1, 100, 'pending', '2026-01-01')`,
          )
          .run(),
      /FOREIGN KEY constraint failed/,
    );
    db.close();
  });

  it('UNIQUE refuses two bookings with the same reference', () => {
    const db = seededDatabase();
    db.prepare('INSERT INTO users (id) VALUES (?)').run('ada');
    const insert = db.prepare(
      `INSERT INTO bookings (id, reference, user_id, event_id, tier_id, quantity, amount_cents, status, created_at)
       VALUES (?, 'ABCDEFGH', 'ada', 'e1', 't1', 1, 100, 'pending', '2026-01-01')`,
    );
    insert.run('b1');
    assert.throws(() => insert.run('b2'), /UNIQUE constraint failed/);
    db.close();
  });
});

// Build 5: the same repository as memory.js, stored in SQLite.
// It only reads and writes. Every rule lives in the services (and the
// constraints in src/db/schema.sql).
//
// Every query uses ? placeholders, so a value can never be read as SQL.
// The statements are prepared once, when the repository is created.

import { openDatabase } from '../db/connection.js';

// Rows use snake_case columns; the rest of the app uses camelCase objects.
// Empty optional columns (NULL) are left out, the same as in memory.js.
function withoutNulls(record) {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== null));
}

const toUser = (row) =>
  row && {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    passwordHash: row.password_hash,
  };

const toEvent = (row) =>
  row && {
    id: row.id,
    organizerId: row.organizer_id,
    title: row.title,
    city: row.city,
    venue: row.venue,
    startsAt: row.starts_at,
    status: row.status,
  };

const toTier = (row) =>
  row && {
    id: row.id,
    eventId: row.event_id,
    name: row.name,
    priceCents: row.price_cents,
    capacity: row.capacity,
    sold: row.sold,
  };

const toBooking = (row) =>
  row &&
  withoutNulls({
    id: row.id,
    reference: row.reference,
    userId: row.user_id,
    eventId: row.event_id,
    tierId: row.tier_id,
    quantity: row.quantity,
    amountCents: row.amount_cents,
    status: row.status,
    chargeId: row.charge_id,
    createdAt: row.created_at,
    paidAt: row.paid_at,
    cancelledAt: row.cancelled_at,
    refundAmountCents: row.refund_amount_cents,
  });

  const toWaitlistEntry = (row) =>
  row && {
    id: row.id,
    tierId: row.tier_id,
    userId: row.user_id,
    quantity: row.quantity,
    status: row.status,
    createdAt: row.created_at,
  };

const toWaitlistOffer = (row) =>
  row && {
    id: row.id,
    entryId: row.entry_id,
    tierId: row.tier_id,
    userId: row.user_id,
    quantity: row.quantity,
    status: row.status,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    acceptedAt: row.accepted_at,
  };

export function createSqliteRepository({ path, db = openDatabase(path) } = {}) {
  const sql = {
    ensureUser: db.prepare('INSERT OR IGNORE INTO users (id) VALUES (?)'),
    insertUser: db.prepare(
      'INSERT INTO users (id, name, email, role, password_hash) VALUES (?, ?, ?, ?, ?)',
    ),
    findUserByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
    findUserById: db.prepare('SELECT * FROM users WHERE id = ?'),

    insertEvent: db.prepare(
      `INSERT INTO events (id, organizer_id, title, city, venue, starts_at, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ),
    findEvent: db.prepare('SELECT * FROM events WHERE id = ?'),
    updateEvent: db.prepare(
      `UPDATE events SET title = ?, city = ?, venue = ?, starts_at = ?, status = ?
       WHERE id = ?`,
    ),
    listEvents: db.prepare('SELECT * FROM events ORDER BY rowid'),
    listEventsByOrganizer: db.prepare('SELECT * FROM events WHERE organizer_id = ? ORDER BY rowid'),

    insertTier: db.prepare(
      `INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, sold)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ),
    findTier: db.prepare('SELECT * FROM ticket_tiers WHERE id = ?'),
    updateTier: db.prepare(
      'UPDATE ticket_tiers SET name = ?, price_cents = ?, capacity = ?, sold = ? WHERE id = ?',
    ),
    listTiersForEvent: db.prepare('SELECT * FROM ticket_tiers WHERE event_id = ? ORDER BY rowid'),

    // THE OVERSELLING FIX. Checking for room and taking the seats happen in one
    // statement, so SQLite does both or neither. If two requests race for the
    // last seat, the second one finds `sold + ? <= capacity` is false and
    // changes no row.
    reserveSeats: db.prepare(
      'UPDATE ticket_tiers SET sold = sold + ? WHERE id = ? AND sold + ? <= capacity',
    ),
    releaseSeats: db.prepare('UPDATE ticket_tiers SET sold = sold - ? WHERE id = ? AND sold >= ?'),

    insertBooking: db.prepare(
      `INSERT INTO bookings (id, reference, user_id, event_id, tier_id, quantity, amount_cents,
                             status, charge_id, created_at, paid_at, cancelled_at, refund_amount_cents)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    findBookingByReference: db.prepare('SELECT * FROM bookings WHERE reference = ?'),
    listBookingsForUser: db.prepare('SELECT * FROM bookings WHERE user_id = ? ORDER BY created_at DESC, rowid DESC'),
    listExpiredPendingBookings: db.prepare("SELECT * FROM bookings WHERE status = 'pending' AND created_at <= ? ORDER BY created_at ASC, rowid ASC"),
    updateBooking: db.prepare(
      `UPDATE bookings
       SET status = ?, charge_id = ?, paid_at = ?, cancelled_at = ?, refund_amount_cents = ?
       WHERE reference = ?`,
    ),
    transitionBooking: db.prepare(
      `UPDATE bookings
       SET status = ?, charge_id = ?, paid_at = ?, cancelled_at = ?, refund_amount_cents = ?
       WHERE reference = ? AND status = ?`,
    ),
  };

  const findEvent = (id) => toEvent(sql.findEvent.get(id));
  const findTier = (id) => toTier(sql.findTier.get(id));
  const findBooking = (reference) => toBooking(sql.findBookingByReference.get(reference));

  return {
    async insertUser(user) {
      sql.insertUser.run(user.id, user.name, user.email, user.role, user.passwordHash);
      return toUser(sql.findUserById.get(user.id));
    },
    async findUserByEmail(email) {
      return toUser(sql.findUserByEmail.get(email));
    },
    async findUserById(id) {
      return toUser(sql.findUserById.get(id));
    },

    async insertEvent(event) {
      sql.ensureUser.run(event.organizerId);
      sql.insertEvent.run(
        event.id,
        event.organizerId,
        event.title,
        event.city,
        event.venue,
        event.startsAt,
        event.status,
      );
      return findEvent(event.id);
    },
    async findEvent(id) {
      return findEvent(id);
    },
    async updateEvent(event) {
      sql.updateEvent.run(event.title, event.city, event.venue, event.startsAt, event.status, event.id);
      return findEvent(event.id);
    },
    async listEvents() {
      return sql.listEvents.all().map(toEvent);
    },
    async listEventsByOrganizer(organizerId) {
      return sql.listEventsByOrganizer.all(organizerId).map(toEvent);
    },

    async insertTier(tier) {
      sql.insertTier.run(tier.id, tier.eventId, tier.name, tier.priceCents, tier.capacity, tier.sold);
      return findTier(tier.id);
    },
    async findTier(id) {
      return findTier(id);
    },
    async updateTier(tier) {
      sql.updateTier.run(tier.name, tier.priceCents, tier.capacity, tier.sold, tier.id);
      return findTier(tier.id);
    },
    async listTiersForEvent(eventId) {
      return sql.listTiersForEvent.all(eventId).map(toTier);
    },

    // true if the seats were taken, false if there was not enough room.
    async reserveSeats(tierId, quantity) {
      return sql.reserveSeats.run(quantity, tierId, quantity).changes === 1;
    },
    // true if the seats were given back.
    async releaseSeats(tierId, quantity) {
      return sql.releaseSeats.run(quantity, tierId, quantity).changes === 1;
    },

    async insertBooking(booking) {
      sql.ensureUser.run(booking.userId);
      sql.insertBooking.run(
        booking.id,
        booking.reference,
        booking.userId,
        booking.eventId,
        booking.tierId,
        booking.quantity,
        booking.amountCents,
        booking.status,
        booking.chargeId ?? null,
        booking.createdAt,
        booking.paidAt ?? null,
        booking.cancelledAt ?? null,
        booking.refundAmountCents ?? null,
      );
      return findBooking(booking.reference);
    },
    async findBookingByReference(reference) {
      return findBooking(reference);
    },
    async listBookingsForUser(userId) {
      return sql.listBookingsForUser.all(userId).map(toBooking);
    },
    async listExpiredPendingBookings(cutoff) {
      return sql.listExpiredPendingBookings.all(cutoff).map(toBooking);
    },

    async updateBooking(booking) {
      sql.updateBooking.run(
        booking.status,
        booking.chargeId ?? null,
        booking.paidAt ?? null,
        booking.cancelledAt ?? null,
        booking.refundAmountCents ?? null,
        booking.reference,
      );

      return findBooking(booking.reference);
    },

    async transitionBooking(booking, expectedStatus) {
      const result = sql.transitionBooking.run(
        booking.status,
        booking.chargeId ?? null,
        booking.paidAt ?? null,
        booking.cancelledAt ?? null,
        booking.refundAmountCents ?? null,
        booking.reference,
        expectedStatus,
      );

      if (result.changes !== 1) {
        return false;
      }

      return findBooking(booking.reference);
    },

    async transitionBookingAndReleaseSeats(booking, expectedStatus) {
      db.exec('BEGIN IMMEDIATE');

      try {
        const result = sql.transitionBooking.run(
          booking.status,
          booking.chargeId ?? null,
          booking.paidAt ?? null,
          booking.cancelledAt ?? null,
          booking.refundAmountCents ?? null,
          booking.reference,
          expectedStatus,
        );

        if (result.changes !== 1) {
          db.exec('ROLLBACK');
          return false;
        }

        const released = sql.releaseSeats.run(
          booking.quantity,
          booking.tierId,
          booking.quantity,
        );

        if (released.changes !== 1) {
          throw new Error('Could not release booking seats');
        }

        db.exec('COMMIT');
        return findBooking(booking.reference);
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    async insertWaitlistEntry(entry) {
      sql.ensureUser.run(entry.userId);

      const result = db.prepare(
        `INSERT INTO waitlist_entries
         (id, tier_id, user_id, quantity, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(tier_id, user_id)
         WHERE status IN ('waiting', 'offered')
         DO NOTHING`,
      ).run(
        entry.id,
        entry.tierId,
        entry.userId,
        entry.quantity,
        entry.status ?? 'waiting',
        entry.createdAt,
      );

      if (result.changes === 0) return false;

      return toWaitlistEntry(
        db.prepare('SELECT * FROM waitlist_entries WHERE id = ?').get(entry.id),
      );
    },

    async findActiveWaitlistEntry(tierId, userId) {
      return toWaitlistEntry(
        db.prepare(
          `SELECT * FROM waitlist_entries
           WHERE tier_id = ? AND user_id = ?
           AND status IN ('waiting', 'offered')
           LIMIT 1`,
        ).get(tierId, userId),
      );
    },

    async listWaitlistEntriesForTier(tierId) {
      return db.prepare(
        `SELECT * FROM waitlist_entries
         WHERE tier_id = ?
         ORDER BY created_at ASC, rowid ASC`,
      ).all(tierId).map(toWaitlistEntry);
    },

    async listWaitlistEntriesForUser(userId) {
      return db.prepare(
        'SELECT * FROM waitlist_entries WHERE user_id = ? ORDER BY created_at DESC, rowid DESC',
      ).all(userId).map(toWaitlistEntry);
    },

    async findWaitlistOfferById(id) {
      return toWaitlistOffer(
        db.prepare('SELECT * FROM waitlist_offers WHERE id = ?').get(id),
      );
    },

    async findActiveWaitlistOfferForTier(tierId) {
      return toWaitlistOffer(
        db.prepare(
          "SELECT * FROM waitlist_offers WHERE tier_id = ? AND status = 'active'",
        ).get(tierId),
      );
    },

    async listWaitlistOffersForUser(userId) {
      return db.prepare(
        'SELECT * FROM waitlist_offers WHERE user_id = ? ORDER BY created_at DESC, rowid DESC',
      ).all(userId).map(toWaitlistOffer);
    },
    async listExpiredWaitlistOffers(now) {
      return db.prepare(
        "SELECT * FROM waitlist_offers WHERE status = 'active' AND expires_at <= ? ORDER BY expires_at ASC, rowid ASC",
      ).all(now.toISOString()).map(toWaitlistOffer);
    },

    async offerNextWaitlistEntry(tierId, offer) {
      db.exec('BEGIN IMMEDIATE');

      try {
        const active = db.prepare(
          "SELECT id FROM waitlist_offers WHERE tier_id = ? AND status = 'active'",
        ).get(tierId);

        if (active) {
          db.exec('COMMIT');
          return false;
        }

        const entry = db.prepare(
          `SELECT * FROM waitlist_entries
           WHERE tier_id = ? AND status = 'waiting'
           ORDER BY created_at ASC, rowid ASC
           LIMIT 1`,
        ).get(tierId);

        if (!entry) {
          db.exec('COMMIT');
          return false;
        }

        const reserved = db.prepare(
          `UPDATE ticket_tiers
           SET sold = sold + ?
           WHERE id = ? AND sold + ? <= capacity`,
        ).run(entry.quantity, tierId, entry.quantity);

        if (reserved.changes !== 1) {
          db.exec('COMMIT');
          return false;
        }

        const offeredEntryUpdate = db.prepare(
          "UPDATE waitlist_entries SET status = 'offered' WHERE id = ? AND status = 'waiting'",
        ).run(entry.id);

        if (offeredEntryUpdate.changes !== 1) {
          throw new Error('Could not transition waitlist entry to offered');
        }

        db.prepare(
          `INSERT INTO waitlist_offers
           (id, entry_id, tier_id, user_id, quantity, status, created_at, expires_at)
           VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`,
        ).run(
          offer.id,
          entry.id,
          tierId,
          entry.user_id,
          entry.quantity,
          offer.createdAt,
          offer.expiresAt,
        );

        db.exec('COMMIT');

        return {
          entry: toWaitlistEntry(
            db.prepare('SELECT * FROM waitlist_entries WHERE id = ?').get(entry.id),
          ),
          offer: toWaitlistOffer(
            db.prepare('SELECT * FROM waitlist_offers WHERE id = ?').get(offer.id),
          ),
        };
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    async acceptWaitlistOffer(offerId, userId, booking, now) {
      db.exec('BEGIN IMMEDIATE');

      try {
        const offer = db.prepare(
          'SELECT * FROM waitlist_offers WHERE id = ?',
        ).get(offerId);

        if (!offer || offer.user_id !== userId || offer.status !== 'active') {
          db.exec('ROLLBACK');
          return false;
        }

        if (new Date(offer.expires_at).getTime() <= now.getTime()) {
          const released = db.prepare(
            'UPDATE ticket_tiers SET sold = sold - ? WHERE id = ? AND sold >= ?',
          ).run(offer.quantity, offer.tier_id, offer.quantity);

          if (released.changes !== 1) {
            throw new Error('Could not release expired offer seats');
          }

          db.prepare(
            "UPDATE waitlist_offers SET status = 'expired' WHERE id = ? AND status = 'active'",
          ).run(offerId);

          const expiredEntryUpdate = db.prepare(
            "UPDATE waitlist_entries SET status = 'expired' WHERE id = ? AND status = 'offered'",
          ).run(offer.entry_id);

          if (expiredEntryUpdate.changes !== 1) {
            throw new Error('Could not transition waitlist entry to expired');
          }

          db.exec('COMMIT');
          return { expired: true, tierId: offer.tier_id };
        }

        const entryUpdate = db.prepare(
          "UPDATE waitlist_entries SET status = 'accepted' WHERE id = ? AND status = 'offered'",
        ).run(offer.entry_id);

        if (entryUpdate.changes !== 1) {
          db.exec('ROLLBACK');
          return false;
        }

        db.prepare(
          `UPDATE waitlist_offers
           SET status = 'accepted', accepted_at = ?
           WHERE id = ? AND status = 'active'`,
        ).run(now.toISOString(), offerId);

        sql.ensureUser.run(booking.userId);

        sql.insertBooking.run(
          booking.id,
          booking.reference,
          booking.userId,
          booking.eventId,
          booking.tierId,
          booking.quantity,
          booking.amountCents,
          booking.status,
          booking.chargeId ?? null,
          booking.createdAt,
          booking.paidAt ?? null,
          booking.cancelledAt ?? null,
          booking.refundAmountCents ?? null,
        );

        db.exec('COMMIT');
        return findBooking(booking.reference);
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    async expireWaitlistOffer(offerId, now) {
      db.exec('BEGIN IMMEDIATE');

      try {
        const offer = db.prepare(
          'SELECT * FROM waitlist_offers WHERE id = ?',
        ).get(offerId);

        if (
          !offer ||
          offer.status !== 'active' ||
          new Date(offer.expires_at).getTime() > now.getTime()
        ) {
          db.exec('ROLLBACK');
          return false;
        }

        const released = db.prepare(
          'UPDATE ticket_tiers SET sold = sold - ? WHERE id = ? AND sold >= ?',
        ).run(offer.quantity, offer.tier_id, offer.quantity);

        if (released.changes !== 1) {
          throw new Error('Could not release expired offer seats');
        }

        db.prepare(
          "UPDATE waitlist_offers SET status = 'expired' WHERE id = ? AND status = 'active'",
        ).run(offerId);

        const expiredEntryUpdate = db.prepare(
          "UPDATE waitlist_entries SET status = 'expired' WHERE id = ? AND status = 'offered'",
        ).run(offer.entry_id);

        if (expiredEntryUpdate.changes !== 1) {
          throw new Error('Could not transition waitlist entry to expired');
        }

        db.exec('COMMIT');
        return offer.tier_id;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },


    close() {
      if (db.isOpen) db.close();
    },
  };
}

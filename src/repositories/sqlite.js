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
  return Object.fromEntries(
    Object.entries(record).filter(([, value]) => value !== null),
  );
}

const toUser = (row) =>
  row && {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    passwordHash: row.password_hash,
    isActive: row.is_active !== 0,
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
    refundCents: row.refund_cents,
    refundId: row.refund_id,
    refundedAt: row.refunded_at,
    checkedInAt: row.checked_in_at,
  });

const toWaitlistEntry = (row) =>
  row && {
    id: row.id,
    userId: row.user_id,
    tierId: row.tier_id,
    quantity: row.quantity,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };

const toWaitlistOffer = (row) =>
  row && {
    id: row.id,
    entryId: row.entry_id,
    tierId: row.tier_id,
    quantity: row.quantity,
    status: row.status,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };

export function createSqliteRepository({ path, db = openDatabase(path) } = {}) {
  const sql = {
    ensureUser: db.prepare(
      'INSERT OR IGNORE INTO users (id) VALUES (?)',
    ),

    insertUser: db.prepare(
      'INSERT INTO users (id, name, email, role, password_hash) VALUES (?, ?, ?, ?, ?)',
    ),

    findUserByEmail: db.prepare(
      'SELECT * FROM users WHERE email = ?',
    ),

    findUserById: db.prepare(
      'SELECT * FROM users WHERE id = ?',
    ),

    listManagedUsers: db.prepare(
      "SELECT * FROM users WHERE role IN ('organizer', 'staff') ORDER BY email",
    ),

    setUserActive: db.prepare(
      "UPDATE users SET is_active = ? WHERE id = ? AND role IN ('organizer', 'staff')",
    ),
    deleteExpiredRateLimits: db.prepare(
      'DELETE FROM rate_limits WHERE reset_at <= ?',
    ),

    consumeRateLimit: db.prepare(`
      INSERT INTO rate_limits (bucket_key, request_count, reset_at)
      VALUES (?, 1, ?)
      ON CONFLICT(bucket_key) DO UPDATE SET
        request_count = CASE
          WHEN rate_limits.reset_at <= ? THEN 1
          ELSE rate_limits.request_count + 1
        END,
        reset_at = CASE
          WHEN rate_limits.reset_at <= ? THEN excluded.reset_at
          ELSE rate_limits.reset_at
        END
      WHERE rate_limits.reset_at <= ?
         OR rate_limits.request_count < ?
      RETURNING request_count
    `),

    insertEvent: db.prepare(
      `INSERT INTO events (
        id, organizer_id, title, city, venue, starts_at, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ),

    findEvent: db.prepare(
      'SELECT * FROM events WHERE id = ?',
    ),

    updateEvent: db.prepare(
      `UPDATE events
       SET title = ?, city = ?, venue = ?, starts_at = ?, status = ?
       WHERE id = ?`,
    ),

    listEvents: db.prepare(
      'SELECT * FROM events ORDER BY rowid',
    ),

    listEventsByOrganizer: db.prepare(
      'SELECT * FROM events WHERE organizer_id = ? ORDER BY rowid',
    ),

    insertTier: db.prepare(
      `INSERT INTO ticket_tiers (
        id, event_id, name, price_cents, capacity, sold
      ) VALUES (?, ?, ?, ?, ?, ?)`,
    ),

    findTier: db.prepare(
      'SELECT * FROM ticket_tiers WHERE id = ?',
    ),

    updateTier: db.prepare(
      `UPDATE ticket_tiers
       SET name = ?, price_cents = ?, capacity = ?, sold = ?
       WHERE id = ?`,
    ),

    listTiersForEvent: db.prepare(
      'SELECT * FROM ticket_tiers WHERE event_id = ? ORDER BY rowid',
    ),

    // Checking availability and reserving seats happen in one statement.
    reserveSeats: db.prepare(
      `UPDATE ticket_tiers
       SET sold = sold + ?
       WHERE id = ? AND sold + ? <= capacity`,
    ),

    releaseSeats: db.prepare(
      `UPDATE ticket_tiers
       SET sold = sold - ?
       WHERE id = ? AND sold >= ?`,
    ),

    reserveWaitlistSeats: db.prepare(
      `UPDATE ticket_tiers
       SET sold = sold + ?
       WHERE id = ? AND sold + ? <= capacity`,
    ),

    findBookingByReference: db.prepare(
      'SELECT * FROM bookings WHERE reference = ?',
    ),

    insertBooking: db.prepare(
      `INSERT INTO bookings (
        id, reference, user_id, event_id, tier_id, quantity, amount_cents,
        status, charge_id, created_at, paid_at, cancelled_at,
        refund_cents, refund_id, refunded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ),

    checkInBooking: db.prepare(`
      UPDATE bookings
      SET status = 'checked_in', checked_in_at = ?
      WHERE reference = ?
        AND event_id = ?
        AND status = 'paid'
    `),

    listBookingsForUser: db.prepare(
      'SELECT * FROM bookings WHERE user_id = ? ORDER BY created_at DESC, rowid DESC',
    ),

    listPendingBookingsBefore: db.prepare(
      `SELECT * FROM bookings
       WHERE status = 'pending' AND created_at <= ?
       ORDER BY created_at ASC, rowid ASC`,
    ),

    updateBooking: db.prepare(
      `UPDATE bookings
       SET status = ?, charge_id = ?, paid_at = ?, cancelled_at = ?,
           refund_cents = ?, refund_id = ?, refunded_at = ?
       WHERE reference = ?`,
    ),

    updateBookingIfStatus: db.prepare(
      `UPDATE bookings
       SET status = ?, charge_id = ?, paid_at = ?, cancelled_at = ?,
           refund_cents = ?, refund_id = ?, refunded_at = ?
       WHERE reference = ? AND status = ?`,
    ),

    insertWaitlistEntry: db.prepare(
      `INSERT INTO waitlist_entries (
        id, user_id, tier_id, quantity, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ),

    findWaitlistEntry: db.prepare(
      'SELECT * FROM waitlist_entries WHERE id = ?',
    ),

    findActiveWaitlistEntry: db.prepare(
      `SELECT * FROM waitlist_entries
       WHERE user_id = ? AND tier_id = ?
         AND status IN ('waiting', 'offered')
       LIMIT 1`,
    ),

    listWaitingEntriesForTier: db.prepare(
      `SELECT * FROM waitlist_entries
       WHERE tier_id = ? AND status = 'waiting'
       ORDER BY created_at ASC, rowid ASC`,
    ),

    updateWaitlistEntry: db.prepare(
      `UPDATE waitlist_entries
       SET status = ?, updated_at = ?
       WHERE id = ?`,
    ),

    // Build 8: create an offer and reserve its seats as one transaction.
    offerWaitlistEntry: db.prepare(
      `UPDATE waitlist_entries
       SET status = 'offered', updated_at = ?
       WHERE id = ? AND status = 'waiting'`,
    ),

    insertWaitlistOffer: db.prepare(
      `INSERT INTO waitlist_offers (
        id, entry_id, tier_id, quantity, status, created_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ),

    findWaitlistOffer: db.prepare(
      'SELECT * FROM waitlist_offers WHERE id = ?',
    ),

    findActiveWaitlistOfferForTier: db.prepare(
      `SELECT * FROM waitlist_offers
       WHERE tier_id = ? AND status = 'offered'
       LIMIT 1`,
    ),

    listExpiredWaitlistOffers: db.prepare(
      `SELECT * FROM waitlist_offers
       WHERE status = 'offered' AND expires_at <= ?
       ORDER BY expires_at ASC, rowid ASC`,
    ),

    listWaitlistOffersForUser: db.prepare(
      `SELECT waitlist_offers.*
       FROM waitlist_offers
       JOIN waitlist_entries
         ON waitlist_entries.id = waitlist_offers.entry_id
       WHERE waitlist_entries.user_id = ?
       ORDER BY waitlist_offers.created_at DESC`,
    ),

    updateWaitlistOffer: db.prepare(
      `UPDATE waitlist_offers
       SET status = ?
       WHERE id = ?`,
    ),

    acceptWaitlistOffer: db.prepare(
      `UPDATE waitlist_offers
       SET status = 'accepted'
       WHERE id = ? AND status = 'offered'`,
    ),

    expireWaitlistOffer: db.prepare(
      `UPDATE waitlist_offers
       SET status = 'expired'
       WHERE id = ? AND status = 'offered' AND expires_at <= ?`,
    ),

    // Build 9: persistent mock payment storage.
    findMockChargeById: db.prepare(
      'SELECT * FROM mock_charges WHERE charge_id = ?',
    ),

    findMockChargeByKey: db.prepare(
      'SELECT * FROM mock_charges WHERE idempotency_key = ?',
    ),

    insertMockCharge: db.prepare(
      `INSERT OR IGNORE INTO mock_charges
       (charge_id, idempotency_key, amount_cents, created_at)
       VALUES (?, ?, ?, ?)`,
    ),

    findMockRefundByKey: db.prepare(
      'SELECT * FROM mock_refunds WHERE idempotency_key = ?',
    ),

    sumMockRefundsForCharge: db.prepare(
      'SELECT COALESCE(SUM(amount_cents), 0) AS total FROM mock_refunds WHERE charge_id = ?',
    ),

    insertMockRefund: db.prepare(
      `INSERT INTO mock_refunds
       (refund_id, charge_id, idempotency_key, amount_cents, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    ),
  };

  const findEvent = (id) =>
    toEvent(sql.findEvent.get(id));

  const findTier = (id) =>
    toTier(sql.findTier.get(id));

  const findBooking = (reference) =>
    toBooking(sql.findBookingByReference.get(reference));

  return {
    async insertUser(user) {
      sql.insertUser.run(
        user.id,
        user.name,
        user.email,
        user.role,
        user.passwordHash,
      );

      return toUser(sql.findUserById.get(user.id));
    },


    async createMockRefund({
      refundId,
      chargeId,
      idempotencyKey,
      amountCents,
    }) {
      db.exec('BEGIN IMMEDIATE');

      try {
        const previous = sql.findMockRefundByKey.get(idempotencyKey);

        if (previous) {
          db.exec('COMMIT');
          return {
            status: 'succeeded',
            refundId: previous.refund_id,
            chargeId: previous.charge_id,
            amountCents: previous.amount_cents,
          };
        }

        const charge = sql.findMockChargeById.get(chargeId);

        if (!charge) {
          db.exec('COMMIT');
          return { status: 'failed', reason: 'Charge not found' };
        }

        if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
          db.exec('COMMIT');
          return { status: 'failed', reason: 'Invalid refund amount' };
        }

        const alreadyRefunded =
          sql.sumMockRefundsForCharge.get(chargeId).total;

        const remaining = charge.amount_cents - alreadyRefunded;

        if (amountCents > remaining) {
          db.exec('COMMIT');
          return {
            status: 'failed',
            reason: 'Refund exceeds remaining charge',
          };
        }

        sql.insertMockRefund.run(
          refundId,
          chargeId,
          idempotencyKey,
          amountCents,
          new Date().toISOString(),
        );

        db.exec('COMMIT');

        return {
          status: 'succeeded',
          refundId,
          chargeId,
          amountCents,
        };
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },


    // Build 9: persistent mock payment storage.
    async findMockChargeById(chargeId) {
      const row = sql.findMockChargeById.get(chargeId);

      return row && {
        status: 'succeeded',
        chargeId: row.charge_id,
        amountCents: row.amount_cents,
      };
    },

    async findMockChargeByKey(idempotencyKey) {
      const row = sql.findMockChargeByKey.get(idempotencyKey);

      return row && {
        status: 'succeeded',
        chargeId: row.charge_id,
        amountCents: row.amount_cents,
      };
    },

    async findMockRefundByKey(idempotencyKey) {
      const row = sql.findMockRefundByKey.get(idempotencyKey);

      return row && {
        status: 'succeeded',
        refundId: row.refund_id,
        chargeId: row.charge_id,
        amountCents: row.amount_cents,
      };
    },
    async saveMockCharge({ chargeId, idempotencyKey, amountCents }) {
      sql.insertMockCharge.run(
        chargeId,
        idempotencyKey,
        amountCents,
        new Date().toISOString(),
      );

      return this.findMockChargeByKey(idempotencyKey);
    },

    async findUserByEmail(email) {
      return toUser(sql.findUserByEmail.get(email));
    },

    async findUserById(id) {
      return toUser(sql.findUserById.get(id));
    },
    async listManagedUsers() {
      return sql.listManagedUsers.all().map(toUser);
    },
    async setUserActive(id, isActive) {
      const result = sql.setUserActive.run(isActive ? 1 : 0, id);
      if (result.changes === 0) return null;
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
      sql.updateEvent.run(
        event.title,
        event.city,
        event.venue,
        event.startsAt,
        event.status,
        event.id,
      );

      return findEvent(event.id);
    },

    async listEvents() {
      return sql.listEvents.all().map(toEvent);
    },

    async listEventsByOrganizer(organizerId) {
      return sql.listEventsByOrganizer.all(organizerId).map(toEvent);
    },

    async insertTier(tier) {
      sql.insertTier.run(
        tier.id,
        tier.eventId,
        tier.name,
        tier.priceCents,
        tier.capacity,
        tier.sold,
      );

      return findTier(tier.id);
    },

    async findTier(id) {
      return findTier(id);
    },

    async updateTier(tier) {
      sql.updateTier.run(
        tier.name,
        tier.priceCents,
        tier.capacity,
        tier.sold,
        tier.id,
      );

      return findTier(tier.id);
    },

    async listTiersForEvent(eventId) {
      return sql.listTiersForEvent.all(eventId).map(toTier);
    },

    // Returns true if seats were reserved, false if there was not enough room.
    async reserveSeats(tierId, quantity) {
      return sql.reserveSeats.run(
        quantity,
        tierId,
        quantity,
      ).changes === 1;
    },

    // Returns true if seats were released.
    async releaseSeats(tierId, quantity) {
      return sql.releaseSeats.run(
        quantity,
        tierId,
        quantity,
      ).changes === 1;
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
        booking.refundCents ?? null,
        booking.refundId ?? null,
        booking.refundedAt ?? null,
      );

      return findBooking(booking.reference);
    },

    async findBookingByReference(reference) {
      return findBooking(reference);
    },

    async checkInBooking(reference, eventId, checkedInAt) {
      const result = sql.checkInBooking.run(
        checkedInAt,
        reference,
        eventId,
      );

      if (result.changes !== 1) {
        return null;
      }

      return findBooking(reference);
    },

    async listBookingsForUser(userId) {
      return sql.listBookingsForUser.all(userId).map(toBooking);
    },

    async listPendingBookingsBefore(cutoff) {
      return sql.listPendingBookingsBefore.all(cutoff).map(toBooking);
    },

    async updateBooking(booking) {
      sql.updateBooking.run(
        booking.status,
        booking.chargeId ?? null,
        booking.paidAt ?? null,
        booking.cancelledAt ?? null,
        booking.refundCents ?? null,
        booking.refundId ?? null,
        booking.refundedAt ?? null,
        booking.reference,
      );

      return findBooking(booking.reference);
    },

    async transitionBookingAndReleaseSeats(booking, expectedStatus) {
      db.exec('BEGIN IMMEDIATE');

      try {
        const result = sql.updateBookingIfStatus.run(
          booking.status,
          booking.chargeId ?? null,
          booking.paidAt ?? null,
          booking.cancelledAt ?? null,
          booking.refundCents ?? null,
          booking.refundId ?? null,
          booking.refundedAt ?? null,
          booking.reference,
          expectedStatus,
        );

        if (result.changes !== 1) {
          db.exec('ROLLBACK');
          return null;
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

      sql.insertWaitlistEntry.run(
        entry.id,
        entry.userId,
        entry.tierId,
        entry.quantity,
        entry.status ?? 'waiting',
        entry.createdAt,
        entry.updatedAt,
      );

      return toWaitlistEntry(
        sql.findWaitlistEntry.get(entry.id),
      );
    },

    async expirePendingBookingAndReleaseSeats(booking) {
      db.exec('BEGIN IMMEDIATE');

      try {
        const result = sql.updateBookingIfStatus.run(
          'expired',
          booking.chargeId ?? null,
          booking.paidAt ?? null,
          booking.cancelledAt ?? null,
          booking.refundCents ?? null,
          booking.refundId ?? null,
          booking.refundedAt ?? null,
          booking.reference,
          'pending',
        );

        if (result.changes !== 1) {
          db.exec('ROLLBACK');
          return null;
        }

        const released = sql.releaseSeats.run(
          booking.quantity,
          booking.tierId,
          booking.quantity,
        );

        if (released.changes !== 1) {
          throw new Error('Could not release expired booking seats');
        }

        db.exec('COMMIT');
        return findBooking(booking.reference);
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    async findWaitlistEntry(id) {
      return toWaitlistEntry(
        sql.findWaitlistEntry.get(id),
      );
    },

    async findActiveWaitlistEntry(userId, tierId) {
      return toWaitlistEntry(
        sql.findActiveWaitlistEntry.get(userId, tierId),
      );
    },

    async listWaitingEntriesForTier(tierId) {
      return sql.listWaitingEntriesForTier
        .all(tierId)
        .map(toWaitlistEntry);
    },

    async updateWaitlistEntry(entry) {
      sql.updateWaitlistEntry.run(
        entry.status,
        entry.updatedAt,
        entry.id,
      );

      return toWaitlistEntry(
        sql.findWaitlistEntry.get(entry.id),
      );
    },

    async createWaitlistOfferAndHoldSeats(entry, offer) {
      db.exec('BEGIN IMMEDIATE');

      try {
        const reserved = sql.reserveWaitlistSeats.run(
          offer.quantity,
          offer.tierId,
          offer.quantity,
        );

        if (reserved.changes !== 1) {
          db.exec('ROLLBACK');
          return null;
        }

        const updated = sql.offerWaitlistEntry.run(
          offer.createdAt,
          entry.id,
        );

        if (updated.changes !== 1) {
          db.exec('ROLLBACK');
          return null;
        }

        sql.insertWaitlistOffer.run(
          offer.id,
          offer.entryId,
          offer.tierId,
          offer.quantity,
          offer.status ?? 'offered',
          offer.createdAt,
          offer.expiresAt,
        );

        db.exec('COMMIT');

        return toWaitlistOffer(
          sql.findWaitlistOffer.get(offer.id),
        );
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    async insertWaitlistOffer(offer) {
      sql.insertWaitlistOffer.run(
        offer.id,
        offer.entryId,
        offer.tierId,
        offer.quantity,
        offer.status ?? 'offered',
        offer.createdAt,
        offer.expiresAt,
      );

      return toWaitlistOffer(
        sql.findWaitlistOffer.get(offer.id),
      );
    },

    async findWaitlistOffer(id) {
      return toWaitlistOffer(
        sql.findWaitlistOffer.get(id),
      );
    },

    async findActiveWaitlistOfferForTier(tierId) {
      return toWaitlistOffer(
        sql.findActiveWaitlistOfferForTier.get(tierId),
      );
    },

    async listExpiredWaitlistOffers(currentTime) {
      return sql.listExpiredWaitlistOffers
        .all(currentTime)
        .map(toWaitlistOffer);
    },

    async listWaitlistOffersForUser(userId) {
      return sql.listWaitlistOffersForUser
        .all(userId)
        .map(toWaitlistOffer);
    },

    async updateWaitlistOffer(offer) {
      sql.updateWaitlistOffer.run(
        offer.status,
        offer.id,
      );

      return toWaitlistOffer(
        sql.findWaitlistOffer.get(offer.id),
      );
    },

    async expireWaitlistOfferAndReleaseSeats(offerId, currentTime) {
      db.exec('BEGIN IMMEDIATE');

      try {
        const offer = sql.findWaitlistOffer.get(offerId);

        if (!offer || offer.status !== 'offered') {
          db.exec('ROLLBACK');
          return null;
        }

        const expired = sql.expireWaitlistOffer.run(
          offerId,
          currentTime,
        );

        if (expired.changes !== 1) {
          db.exec('ROLLBACK');
          return null;
        }

        const entry = sql.findWaitlistEntry.get(offer.entry_id);

        if (entry && entry.status === 'offered') {
          sql.updateWaitlistEntry.run(
            'expired',
            currentTime,
            entry.id,
          );
        }

        const released = sql.releaseSeats.run(
          offer.quantity,
          offer.tier_id,
          offer.quantity,
        );

        if (released.changes !== 1) {
          throw new Error('Could not release expired waitlist offer seats');
        }

        db.exec('COMMIT');

        return toWaitlistOffer(
          sql.findWaitlistOffer.get(offerId),
        );
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    async acceptWaitlistOfferAndCreateBooking(
      offerId,
      userId,
      booking,
      currentTime,
    ) {
      db.exec('BEGIN IMMEDIATE');

      try {
        const offer = sql.findWaitlistOffer.get(offerId);

        if (
          !offer ||
          offer.status !== 'offered' ||
          offer.expires_at <= currentTime
        ) {
          db.exec('ROLLBACK');
          return null;
        }

        const entry = sql.findWaitlistEntry.get(offer.entry_id);

        if (
          !entry ||
          entry.user_id !== userId ||
          entry.status !== 'offered'
        ) {
          db.exec('ROLLBACK');
          return null;
        }

        const accepted = sql.acceptWaitlistOffer.run(offerId);

        if (accepted.changes !== 1) {
          db.exec('ROLLBACK');
          return null;
        }

        sql.updateWaitlistEntry.run(
          'accepted',
          currentTime,
          entry.id,
        );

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
          booking.refundCents ?? null,
          booking.refundId ?? null,
          booking.refundedAt ?? null,
        );

        db.exec('COMMIT');

        return findBooking(booking.reference);
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    async consumeRateLimit(bucketKey, limit, windowMs, currentTime) {
      sql.deleteExpiredRateLimits.run(currentTime);

      const result = sql.consumeRateLimit.get(
        bucketKey,
        currentTime + windowMs,
        currentTime,
        currentTime,
        currentTime,
        limit,
      );

      return Boolean(result);
    },

    close() {
      if (db.isOpen) {
        db.close();
      }
    },
  };
}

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
    holdUntil: row.hold_until,
    paidAt: row.paid_at,
    cancelledAt: row.cancelled_at,
    checkedInAt: row.checked_in_at,
  });
const toWaitlistEntry = (row) =>
  row &&
  {
    id: row.id,
    userId: row.user_id,
    eventId: row.event_id,
    tierId: row.tier_id,
    quantity: row.quantity,
    status: row.status,
    createdAt: row.created_at,
  };
const toWaitlistOffer = (row) =>
  row &&
  withoutNulls({
    id: row.id,
    waitlistId: row.waitlist_id,
    tierId: row.tier_id,
    quantity: row.quantity,
    status: row.status,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    acceptedAt: row.accepted_at,
  });
const toRefund = (row) =>
  row &&
  withoutNulls({
    id: row.id,
    bookingId: row.booking_id,
    amountCents: row.amount_cents,
    idempotencyKey: row.idempotency_key,
    status: row.status,
    gatewayRef: row.gateway_ref,
    createdAt: row.created_at,
    completedAt: row.completed_at,
  });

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
    findActiveWaitlistEntry: db.prepare(
      `SELECT * FROM waitlist_entries
       WHERE user_id = ? AND tier_id = ?
         AND status IN ('waiting', 'offered')
       ORDER BY created_at ASC, rowid ASC
       LIMIT 1`,
    ),
    insertWaitlistEntry: db.prepare(
      `INSERT INTO waitlist_entries
       (id, user_id, event_id, tier_id, quantity, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ),
    listWaitingWaitlistEntries: db.prepare(
      `SELECT * FROM waitlist_entries
       WHERE tier_id = ? AND status = 'waiting'
       ORDER BY created_at ASC, rowid ASC`,
    ),
    findWaitlistEntryById: db.prepare(
      'SELECT * FROM waitlist_entries WHERE id = ?',
    ),
    updateWaitlistEntry: db.prepare(
      'UPDATE waitlist_entries SET status = ?, created_at = ? WHERE id = ?',
    ),
    insertWaitlistOffer: db.prepare(
      `INSERT INTO waitlist_offers
       (id, waitlist_id, tier_id, quantity, status, created_at, expires_at, accepted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    findWaitlistOfferById: db.prepare(
      'SELECT * FROM waitlist_offers WHERE id = ?',
    ),
    listActiveWaitlistOffers: db.prepare(
      `SELECT * FROM waitlist_offers
       WHERE tier_id = ? AND status = 'active'
       ORDER BY expires_at ASC, rowid ASC`,
    ),
    updateWaitlistOffer: db.prepare(
      'UPDATE waitlist_offers SET status = ?, accepted_at = ? WHERE id = ?',
    ),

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
                             status, charge_id, created_at, hold_until, paid_at, cancelled_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    findBookingByReference: db.prepare('SELECT * FROM bookings WHERE reference = ?'),
        checkInBooking: db.prepare(
      `UPDATE bookings SET status = 'checked_in', checked_in_at = ?
       WHERE reference = ? AND status = 'paid'`,
    ),
    listBookingsForUser: db.prepare('SELECT * FROM bookings WHERE user_id = ? ORDER BY created_at DESC, rowid DESC'),
    listExpiredPendingBookings: db.prepare(
      `SELECT * FROM bookings
       WHERE status = 'pending'
         AND hold_until IS NOT NULL
         AND hold_until <= ?
       ORDER BY hold_until ASC, rowid ASC`,
    ),
    updateBooking: db.prepare(
      `UPDATE bookings SET status = ?, charge_id = ?, paid_at = ?, cancelled_at = ?, hold_until = ?
       WHERE reference = ?`,
    ),
    findBookingById: db.prepare('SELECT * FROM bookings WHERE id = ?'),
    insertRefund: db.prepare(
      `INSERT INTO refunds
       (id, booking_id, amount_cents, idempotency_key, status, gateway_ref, created_at, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    findRefundByBookingId: db.prepare('SELECT * FROM refunds WHERE booking_id = ?'),
    findRefundByIdempotencyKey: db.prepare('SELECT * FROM refunds WHERE idempotency_key = ?'),
    markBookingRefunded: db.prepare(
      `UPDATE bookings SET status = 'refunded' WHERE id = ? AND status = 'paid'`,
    ),
    markRefundSucceeded: db.prepare(
      `UPDATE refunds SET status = 'succeeded', gateway_ref = ?, completed_at = ?
       WHERE booking_id = ? AND status = 'pending'`,
    ),
    cancelBooking: db.prepare(
      `UPDATE bookings SET status = 'cancelled', cancelled_at = ?
       WHERE id = ? AND status = ?`,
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
    async findActiveWaitlistEntry(userId, tierId) {
      return toWaitlistEntry(sql.findActiveWaitlistEntry.get(userId, tierId));
    },
    async insertWaitlistEntry(entry) {
      sql.ensureUser.run(entry.userId);
      sql.insertWaitlistEntry.run(
        entry.id,
        entry.userId,
        entry.eventId,
        entry.tierId,
        entry.quantity,
        entry.status,
        entry.createdAt,
      );
      return toWaitlistEntry(
        db.prepare('SELECT * FROM waitlist_entries WHERE id = ?').get(entry.id),
      );
    },
    async listWaitingWaitlistEntries(tierId) {
      return sql.listWaitingWaitlistEntries.all(tierId).map(toWaitlistEntry);
    },
    async findWaitlistEntryById(id) {
      return toWaitlistEntry(sql.findWaitlistEntryById.get(id));
    },
    async updateWaitlistEntry(entry) {
      sql.updateWaitlistEntry.run(entry.status, entry.createdAt, entry.id);
      return toWaitlistEntry(sql.findWaitlistEntryById.get(entry.id));
    },
    async insertWaitlistOffer(offer) {
      sql.insertWaitlistOffer.run(
        offer.id,
        offer.waitlistId,
        offer.tierId,
        offer.quantity,
        offer.status,
        offer.createdAt,
        offer.expiresAt,
        offer.acceptedAt ?? null,
      );
      return toWaitlistOffer(sql.findWaitlistOfferById.get(offer.id));
    },
    async findWaitlistOfferById(id) {
      return toWaitlistOffer(sql.findWaitlistOfferById.get(id));
    },
    async listActiveWaitlistOffers(tierId) {
      return sql.listActiveWaitlistOffers.all(tierId).map(toWaitlistOffer);
    },
    async createWaitlistOffer({ offer, waitlistEntryId }) {
      db.exec('BEGIN IMMEDIATE');

      try {
        const entry = sql.findWaitlistEntryById.get(waitlistEntryId);

        if (
          !entry ||
          entry.status !== 'waiting' ||
          offer.waitlistId !== entry.id ||
          offer.tierId !== entry.tier_id ||
          offer.quantity !== entry.quantity
        ) {
          db.exec('ROLLBACK');
          return undefined;
        }

        if (sql.reserveSeats.run(entry.quantity, entry.tier_id, entry.quantity).changes !== 1) {
          db.exec('ROLLBACK');
          return undefined;
        }

        sql.updateWaitlistEntry.run('offered', entry.created_at, entry.id);
        sql.insertWaitlistOffer.run(
          offer.id,
          offer.waitlistId,
          offer.tierId,
          offer.quantity,
          offer.status,
          offer.createdAt,
          offer.expiresAt,
          offer.acceptedAt ?? null,
        );

        db.exec('COMMIT');
        return toWaitlistOffer(sql.findWaitlistOfferById.get(offer.id));
      } catch (error) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // Preserve the original error if rollback itself fails.
        }
        throw error;
      }
    },
    async acceptWaitlistOfferAndCreateBooking({ offerId, acceptedAt, booking }) {
      db.exec('BEGIN IMMEDIATE');

      try {
        const offer = sql.findWaitlistOfferById.get(offerId);

        if (!offer || offer.status !== 'active') {
          db.exec('ROLLBACK');
          return undefined;
        }

        if (new Date(offer.expires_at).getTime() <= new Date(acceptedAt).getTime()) {
          db.exec('ROLLBACK');
          return { expired: true };
        }

        const entry = sql.findWaitlistEntryById.get(offer.waitlist_id);

        if (
          !entry ||
          entry.status !== 'offered' ||
          booking.userId !== entry.user_id ||
          booking.eventId !== entry.event_id ||
          booking.tierId !== offer.tier_id ||
          booking.quantity !== offer.quantity
        ) {
          db.exec('ROLLBACK');
          return undefined;
        }

        sql.ensureUser.run(booking.userId);
        sql.updateWaitlistOffer.run('accepted', acceptedAt, offerId);
        sql.updateWaitlistEntry.run('fulfilled', entry.created_at, entry.id);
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
          booking.holdUntil ?? null,
          booking.paidAt ?? null,
          booking.cancelledAt ?? null,
        );

        db.exec('COMMIT');
        return findBooking(booking.reference);
      } catch (error) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // Preserve the original error if rollback itself fails.
        }
        throw error;
      }
    },
    async expireWaitlistOffer({ offerId, expiredAt, replacementEntry }) {
      db.exec('BEGIN IMMEDIATE');

      try {
        const offer = sql.findWaitlistOfferById.get(offerId);

        if (
          !offer ||
          offer.status !== 'active' ||
          new Date(offer.expires_at).getTime() > new Date(expiredAt).getTime()
        ) {
          db.exec('ROLLBACK');
          return undefined;
        }

        const entry = sql.findWaitlistEntryById.get(offer.waitlist_id);
        const tier = sql.findTier.get(offer.tier_id);

        if (
          !entry ||
          entry.status !== 'offered' ||
          !tier ||
          tier.sold < offer.quantity
        ) {
          db.exec('ROLLBACK');
          return undefined;
        }

        if (sql.releaseSeats.run(offer.quantity, offer.tier_id, offer.quantity).changes !== 1) {
          throw new Error('Unable to release expired waitlist offer seats');
        }

        sql.updateWaitlistOffer.run('expired', null, offerId);
        sql.updateWaitlistEntry.run('removed', entry.created_at, entry.id);

        if (replacementEntry) {
          if (
            replacementEntry.userId !== entry.user_id ||
            replacementEntry.eventId !== entry.event_id ||
            replacementEntry.tierId !== entry.tier_id ||
            replacementEntry.quantity !== entry.quantity ||
            replacementEntry.status !== 'waiting'
          ) {
            db.exec('ROLLBACK');
            return undefined;
          }

          sql.ensureUser.run(replacementEntry.userId);
          sql.insertWaitlistEntry.run(
            replacementEntry.id,
            replacementEntry.userId,
            replacementEntry.eventId,
            replacementEntry.tierId,
            replacementEntry.quantity,
            replacementEntry.status,
            replacementEntry.createdAt,
          );
        }

        db.exec('COMMIT');
        return replacementEntry
          ? toWaitlistEntry(sql.findWaitlistEntryById.get(replacementEntry.id))
          : undefined;
      } catch (error) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // Preserve the original error if rollback itself fails.
        }
        throw error;
      }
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
        booking.holdUntil ?? null,
        booking.paidAt ?? null,
        booking.cancelledAt ?? null,
      );
      return findBooking(booking.reference);
    },
        async findBookingByReference(reference) {
      return findBooking(reference);
    },
    async checkInBooking({ reference, checkedInAt }) {
      // true only for the one call that actually changed the row
      return sql.checkInBooking.run(checkedInAt, reference).changes === 1;
    },
    async listBookingsForUser(userId) {
      return sql.listBookingsForUser.all(userId).map(toBooking);
    },
    async updateBooking(booking) {
      sql.updateBooking.run(
        booking.status,
        booking.chargeId ?? null,
        booking.paidAt ?? null,
        booking.cancelledAt ?? null,
        booking.holdUntil ?? null,
        booking.reference,
      );
      return findBooking(booking.reference);
    },
    async createRefund(refund) {
      const existingForBooking = sql.findRefundByBookingId.get(refund.bookingId);

      if (existingForBooking) {
        if (existingForBooking.idempotency_key === refund.idempotencyKey) {
          return toRefund(existingForBooking);
        }

        throw new Error('A refund already exists for this booking');
      }

      const existingForKey = sql.findRefundByIdempotencyKey.get(refund.idempotencyKey);

      if (existingForKey) {
        throw new Error('UNIQUE constraint failed: refunds.idempotency_key');
      }

      if (!sql.findBookingById.get(refund.bookingId)) {
        throw new Error('Booking not found');
      }

      sql.insertRefund.run(
        refund.id,
        refund.bookingId,
        refund.amountCents,
        refund.idempotencyKey,
        refund.status,
        refund.gatewayRef ?? null,
        refund.createdAt,
        refund.completedAt ?? null,
      );

      return toRefund(sql.findRefundByBookingId.get(refund.bookingId));
    },

    async findRefundByBookingId(bookingId) {
      return toRefund(sql.findRefundByBookingId.get(bookingId));
    },

    async finalizeRefund({ bookingId, gatewayRef, completedAt }) {
      db.exec('BEGIN IMMEDIATE');

      try {
        const refund = sql.findRefundByBookingId.get(bookingId);
        const booking = sql.findBookingById.get(bookingId);

        if (!refund || !booking) {
          db.exec('ROLLBACK');
          return undefined;
        }

        if (refund.status === 'succeeded' && booking.status === 'refunded') {
          db.exec('COMMIT');
          return {
            booking: toBooking(booking),
            refund: toRefund(refund),
          };
        }

        if (refund.status !== 'pending' || booking.status !== 'paid') {
          db.exec('ROLLBACK');
          return undefined;
        }

        const tier = sql.findTier.get(booking.tier_id);

        if (!tier || tier.sold < booking.quantity) {
          throw new Error('Unable to release booking seats');
        }

        const released = sql.releaseSeats.run(
          booking.quantity,
          booking.tier_id,
          booking.quantity,
        );

        if (released.changes !== 1) {
          throw new Error('Unable to release booking seats');
        }

        const bookingUpdate = sql.markBookingRefunded.run(bookingId);

        if (bookingUpdate.changes !== 1) {
          throw new Error('Unable to update refunded booking');
        }

        const refundUpdate = sql.markRefundSucceeded.run(
          gatewayRef,
          completedAt,
          bookingId,
        );

        if (refundUpdate.changes !== 1) {
          throw new Error('Unable to finalize refund');
        }

        db.exec('COMMIT');

        return {
          booking: toBooking(sql.findBookingById.get(bookingId)),
          refund: toRefund(sql.findRefundByBookingId.get(bookingId)),
        };
      } catch (error) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // Preserve the original error if rollback itself fails.
        }

        throw error;
      }
    },

    async listExpiredPendingBookings(asOf) {
      const asOfTime = new Date(asOf).getTime();

      if (!Number.isFinite(asOfTime)) {
        throw new TypeError('A valid expiry check date is required');
      }

      return sql.listExpiredPendingBookings
        .all(new Date(asOfTime).toISOString())
        .map(toBooking);
    },

    async expirePendingBookingAndReleaseSeats({ bookingId, expiredAt }) {
      const expiredAtTime = new Date(expiredAt).getTime();

      if (!Number.isFinite(expiredAtTime)) {
        throw new TypeError('A valid expiry date is required');
      }

      const expiryTimestamp = new Date(expiredAtTime).toISOString();

      db.exec('BEGIN IMMEDIATE');

      try {
        const booking = sql.findBookingById.get(bookingId);

        if (
          !booking ||
          booking.status !== 'pending' ||
          !booking.hold_until ||
          new Date(booking.hold_until).getTime() > expiredAtTime
        ) {
          db.exec('ROLLBACK');
          return undefined;
        }

        const tier = sql.findTier.get(booking.tier_id);

        if (!tier || tier.sold < booking.quantity) {
          throw new Error('Unable to release booking seats');
        }

        const released = sql.releaseSeats.run(
          booking.quantity,
          booking.tier_id,
          booking.quantity,
        );

        if (released.changes !== 1) {
          throw new Error('Unable to release booking seats');
        }

        const cancelled = sql.cancelBooking.run(
          expiryTimestamp,
          bookingId,
          'pending',
        );

        if (cancelled.changes !== 1) {
          throw new Error('Unable to cancel expired booking');
        }

        db.exec('COMMIT');
        return toBooking(sql.findBookingById.get(bookingId));
      } catch (error) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // Preserve the original error if rollback itself fails.
        }

        throw error;
      }
    },
    async cancelBookingAndReleaseSeats({ bookingId, expectedStatus, cancelledAt }) {
      db.exec('BEGIN IMMEDIATE');

      try {
        const booking = sql.findBookingById.get(bookingId);

        if (
          !booking ||
          booking.status !== expectedStatus ||
          !['pending', 'paid'].includes(expectedStatus)
        ) {
          db.exec('ROLLBACK');
          return undefined;
        }

        const tier = sql.findTier.get(booking.tier_id);

        if (!tier || tier.sold < booking.quantity) {
          throw new Error('Unable to release booking seats');
        }

        const released = sql.releaseSeats.run(
          booking.quantity,
          booking.tier_id,
          booking.quantity,
        );

        if (released.changes !== 1) {
          throw new Error('Unable to release booking seats');
        }

        const cancelled = sql.cancelBooking.run(
          cancelledAt,
          bookingId,
          expectedStatus,
        );

        if (cancelled.changes !== 1) {
          throw new Error('Unable to cancel booking');
        }

        db.exec('COMMIT');

        return toBooking(sql.findBookingById.get(bookingId));
      } catch (error) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // Preserve the original error if rollback itself fails.
        }

        throw error;
      }
    },

    close() {
      if (db.isOpen) db.close();
    },
  };
}



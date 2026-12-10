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
    refundCents: row.refund_cents,
    checkedInAt: row.checked_in_at,
  });

const toEntry = (row) =>
  row &&
  withoutNulls({
    id: row.id,
    tierId: row.tier_id,
    userId: row.user_id,
    quantity: row.quantity,
    status: row.status,
    createdAt: row.created_at,
    offeredAt: row.offered_at,
    offerExpiresAt: row.offer_expires_at,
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
    // The guard is in the statement: capacity may not drop below what is sold,
    // even if a booking lands between the service's check and this update.
    updateTierDetails: db.prepare(
      'UPDATE ticket_tiers SET name = ?, price_cents = ?, capacity = ? WHERE id = ? AND sold <= ?',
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
                             status, charge_id, created_at, paid_at, cancelled_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    findBookingByReference: db.prepare('SELECT * FROM bookings WHERE reference = ?'),
    listBookingsForUser: db.prepare('SELECT * FROM bookings WHERE user_id = ? ORDER BY created_at DESC, rowid DESC'),
    listBookingsForEvent: db.prepare('SELECT * FROM bookings WHERE event_id = ? ORDER BY created_at DESC, rowid DESC'),
    updateBooking: db.prepare(
      `UPDATE bookings SET status = ?, charge_id = ?, paid_at = ?, cancelled_at = ?
       WHERE reference = ?`,
    ),
    // Compare-and-set: the row changes only if it is STILL in the status we
    // expect. Of two requests that race, exactly one sees changes === 1.
    transitionBooking: db.prepare(
      `UPDATE bookings SET status = ?, cancelled_at = ?, refund_cents = ?
       WHERE reference = ? AND status = ?`,
    ),
    // Check-in. Like transitionBooking, the row changes only if it is STILL paid,
    // so of two staff scanning the same code at once, exactly one gets changes === 1.
    checkInBooking: db.prepare(
      "UPDATE bookings SET status = 'checked_in', checked_in_at = ? WHERE reference = ? AND status = 'paid'",
    ),
    assignStaff: db.prepare('INSERT OR IGNORE INTO event_staff (event_id, user_id) VALUES (?, ?)'),
    listEventsForStaff: db.prepare(
      `SELECT events.* FROM events JOIN event_staff ON event_staff.event_id = events.id
       WHERE event_staff.user_id = ? ORDER BY events.starts_at, events.rowid`,
    ),
    findStaffAssignment: db.prepare('SELECT 1 AS found FROM event_staff WHERE event_id = ? AND user_id = ?'),
    listPendingBookingsBefore: db.prepare(
      "SELECT * FROM bookings WHERE status = 'pending' AND created_at <= ? ORDER BY created_at, rowid",
    ),

    insertEntry: db.prepare(
      `INSERT INTO waitlist_entries (id, tier_id, user_id, quantity, status, created_at, offered_at, offer_expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    findEntry: db.prepare('SELECT * FROM waitlist_entries WHERE id = ?'),
    findActiveEntry: db.prepare(
      "SELECT * FROM waitlist_entries WHERE tier_id = ? AND user_id = ? AND status IN ('waiting', 'offered')",
    ),
    listWaitingForTier: db.prepare(
      "SELECT * FROM waitlist_entries WHERE tier_id = ? AND status = 'waiting' ORDER BY created_at, rowid",
    ),
    listEntriesForUser: db.prepare(
      "SELECT * FROM waitlist_entries WHERE user_id = ? AND status IN ('waiting', 'offered') ORDER BY created_at, rowid",
    ),
    listOffersExpiredBefore: db.prepare(
      "SELECT * FROM waitlist_entries WHERE status = 'offered' AND offer_expires_at <= ? ORDER BY offer_expires_at, rowid",
    ),
    transitionEntry: db.prepare(
      `UPDATE waitlist_entries SET status = ?, offered_at = ?, offer_expires_at = ?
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
    async updateTierDetails(tierId, { name, priceCents, capacity }) {
      return sql.updateTierDetails.run(name, priceCents, capacity, tierId, capacity).changes === 1;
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
      );
      return findBooking(booking.reference);
    },
    async findBookingByReference(reference) {
      return findBooking(reference);
    },
    async listBookingsForUser(userId) {
      return sql.listBookingsForUser.all(userId).map(toBooking);
    },
    async listBookingsForEvent(eventId) {
      return sql.listBookingsForEvent.all(eventId).map(toBooking);
    },
    async updateBooking(booking) {
      sql.updateBooking.run(
        booking.status,
        booking.chargeId ?? null,
        booking.paidAt ?? null,
        booking.cancelledAt ?? null,
        booking.reference,
      );
      return findBooking(booking.reference);
    },

    // true if THIS call moved the booking from `from` to `status`.
    async transitionBooking(reference, from, { status, cancelledAt = null, refundCents = null }) {
      return sql.transitionBooking.run(status, cancelledAt, refundCents, reference, from).changes === 1;
    },
    // true if THIS call admitted the booking (it was paid and not yet checked in).
    async checkInBooking(reference, checkedInAt) {
      return sql.checkInBooking.run(checkedInAt, reference).changes === 1;
    },
    async assignStaff(eventId, userId) {
      sql.assignStaff.run(eventId, userId);
    },
    async listEventsForStaff(userId) {
      return sql.listEventsForStaff.all(userId).map(toEvent);
    },
    async isStaffAssigned(eventId, userId) {
      return sql.findStaffAssignment.get(eventId, userId) !== undefined;
    },
    async listPendingBookingsBefore(isoTime) {
      return sql.listPendingBookingsBefore.all(isoTime).map(toBooking);
    },

    async insertWaitlistEntry(entry) {
      sql.ensureUser.run(entry.userId);
      sql.insertEntry.run(
        entry.id,
        entry.tierId,
        entry.userId,
        entry.quantity,
        entry.status,
        entry.createdAt,
        entry.offeredAt ?? null,
        entry.offerExpiresAt ?? null,
      );
      return toEntry(sql.findEntry.get(entry.id));
    },
    async findWaitlistEntry(id) {
      return toEntry(sql.findEntry.get(id));
    },
    async findActiveWaitlistEntry(tierId, userId) {
      return toEntry(sql.findActiveEntry.get(tierId, userId));
    },
    async listWaitingForTier(tierId) {
      return sql.listWaitingForTier.all(tierId).map(toEntry);
    },
    async listWaitlistForUser(userId) {
      return sql.listEntriesForUser.all(userId).map(toEntry);
    },
    async listOffersExpiredBefore(isoTime) {
      return sql.listOffersExpiredBefore.all(isoTime).map(toEntry);
    },
    async transitionWaitlistEntry(id, from, { status, offeredAt = null, offerExpiresAt = null }) {
      return sql.transitionEntry.run(status, offeredAt, offerExpiresAt, id, from).changes === 1;
    },

    close() {
      if (db.isOpen) db.close();
    },
  };
}

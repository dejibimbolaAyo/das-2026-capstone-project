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
    expiredAt: row.expired_at,
    checkedInAt: row.checked_in_at,
  });

const toWaitlistEntry = (row) =>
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
    listEventsByOrganizerPage: db.prepare('SELECT * FROM events WHERE organizer_id = ? ORDER BY rowid DESC LIMIT ? OFFSET ?'),
    countEventsByOrganizer: db.prepare('SELECT COUNT(*) AS n FROM events WHERE organizer_id = ?'),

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
                             status, charge_id, created_at, paid_at, cancelled_at, refund_cents, expired_at,
                             checked_in_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    findBookingByReference: db.prepare('SELECT * FROM bookings WHERE reference = ?'),
    listBookingsForUser: db.prepare('SELECT * FROM bookings WHERE user_id = ? ORDER BY created_at DESC, rowid DESC'),
    listBookingsForUserPage: db.prepare(
      'SELECT * FROM bookings WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?',
    ),
    countBookingsForUser: db.prepare('SELECT COUNT(*) AS n FROM bookings WHERE user_id = ?'),
    listPendingBookingsCreatedAtOrBefore: db.prepare(
      "SELECT * FROM bookings WHERE status = 'pending' AND created_at <= ? ORDER BY created_at, rowid",
    ),
    // Compare-and-set: the row changes only if it still has the status the
    // caller read. Two requests racing to move the same booking cannot both win.
    transitionBooking: db.prepare(
      `UPDATE bookings
       SET status = ?, charge_id = ?, paid_at = ?, cancelled_at = ?, refund_cents = ?, expired_at = ?,
           checked_in_at = ?
       WHERE reference = ? AND status = ?`,
    ),

    // A conflict on the primary key means the person is already assigned.
    assignStaff: db.prepare(
      'INSERT INTO event_staff (event_id, user_id, assigned_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
    ),
    isStaffAssigned: db.prepare('SELECT 1 AS assigned FROM event_staff WHERE event_id = ? AND user_id = ?'),
    listStaffForEvent: db.prepare(
      `SELECT users.* FROM event_staff JOIN users ON users.id = event_staff.user_id
       WHERE event_staff.event_id = ? ORDER BY event_staff.rowid`,
    ),
    listEventsForStaff: db.prepare(
      `SELECT events.* FROM event_staff JOIN events ON events.id = event_staff.event_id
       WHERE event_staff.user_id = ? ORDER BY event_staff.rowid`,
    ),

    // A conflict on the one-active-entry index means the person is already in line.
    insertWaitlistEntry: db.prepare(
      `INSERT INTO waitlist_entries (id, tier_id, user_id, quantity, status, created_at, offered_at, offer_expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT DO NOTHING`,
    ),
    findWaitlistEntry: db.prepare('SELECT * FROM waitlist_entries WHERE id = ?'),
    listWaitlistForUser: db.prepare('SELECT * FROM waitlist_entries WHERE user_id = ? ORDER BY rowid DESC'),
    listWaitlistForUserPage: db.prepare('SELECT * FROM waitlist_entries WHERE user_id = ? ORDER BY rowid DESC LIMIT ? OFFSET ?'),
    countWaitlistForUser: db.prepare('SELECT COUNT(*) AS n FROM waitlist_entries WHERE user_id = ?'),
    findFirstWaitingEntry: db.prepare(
      "SELECT * FROM waitlist_entries WHERE tier_id = ? AND status = 'waiting' ORDER BY rowid LIMIT 1",
    ),
    listOffersExpiringAtOrBefore: db.prepare(
      "SELECT * FROM waitlist_entries WHERE status = 'offered' AND offer_expires_at <= ? ORDER BY rowid",
    ),
    transitionWaitlistEntry: db.prepare(
      `UPDATE waitlist_entries SET status = ?, offered_at = ?, offer_expires_at = ?
       WHERE id = ? AND status = ?`,
    ),
  };

  const findEvent = (id) => toEvent(sql.findEvent.get(id));
  const findTier = (id) => toTier(sql.findTier.get(id));
  const findBooking = (reference) => toBooking(sql.findBookingByReference.get(reference));
  const findWaitlistEntry = (id) => toWaitlistEntry(sql.findWaitlistEntry.get(id));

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
    async listEventsByOrganizerPage(organizerId, { limit, offset }) {
      return sql.listEventsByOrganizerPage.all(organizerId, limit, offset).map(toEvent);
    },
    async countEventsByOrganizer(organizerId) {
      return sql.countEventsByOrganizer.get(organizerId).n;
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
        booking.refundCents ?? null,
        booking.expiredAt ?? null,
        booking.checkedInAt ?? null,
      );
      return findBooking(booking.reference);
    },
    async findBookingByReference(reference) {
      return findBooking(reference);
    },
    async listBookingsForUser(userId) {
      return sql.listBookingsForUser.all(userId).map(toBooking);
    },
    async listBookingsForUserPage(userId, { limit, offset }) {
      return sql.listBookingsForUserPage.all(userId, limit, offset).map(toBooking);
    },
    async countBookingsForUser(userId) {
      return sql.countBookingsForUser.get(userId).n;
    },
    async listPendingBookingsCreatedAtOrBefore(cutoff) {
      return sql.listPendingBookingsCreatedAtOrBefore.all(cutoff).map(toBooking);
    },
    // The updated booking, or undefined if it no longer had status `fromStatus`.
    async transitionBooking(fromStatus, booking) {
      const result = sql.transitionBooking.run(
        booking.status,
        booking.chargeId ?? null,
        booking.paidAt ?? null,
        booking.cancelledAt ?? null,
        booking.refundCents ?? null,
        booking.expiredAt ?? null,
        booking.checkedInAt ?? null,
        booking.reference,
        fromStatus,
      );
      return result.changes === 1 ? findBooking(booking.reference) : undefined;
    },

    // true if the person was assigned, false if they already were.
    async assignStaff({ eventId, userId, assignedAt }) {
      return sql.assignStaff.run(eventId, userId, assignedAt).changes === 1;
    },
    async isStaffAssigned(eventId, userId) {
      return sql.isStaffAssigned.get(eventId, userId) !== undefined;
    },
    async listStaffForEvent(eventId) {
      return sql.listStaffForEvent.all(eventId).map(toUser);
    },
    async listEventsForStaff(userId) {
      return sql.listEventsForStaff.all(userId).map(toEvent);
    },

    // The entry, or undefined if the person already has a place in line for this tier.
    async insertWaitlistEntry(entry) {
      sql.ensureUser.run(entry.userId);
      const result = sql.insertWaitlistEntry.run(
        entry.id,
        entry.tierId,
        entry.userId,
        entry.quantity,
        entry.status,
        entry.createdAt,
        entry.offeredAt ?? null,
        entry.offerExpiresAt ?? null,
      );
      return result.changes === 1 ? findWaitlistEntry(entry.id) : undefined;
    },
    async findWaitlistEntry(id) {
      return findWaitlistEntry(id);
    },
    async listWaitlistForUser(userId) {
      return sql.listWaitlistForUser.all(userId).map(toWaitlistEntry);
    },
    async listWaitlistForUserPage(userId, { limit, offset }) {
      return sql.listWaitlistForUserPage.all(userId, limit, offset).map(toWaitlistEntry);
    },
    async countWaitlistForUser(userId) {
      return sql.countWaitlistForUser.get(userId).n;
    },
    async findFirstWaitingEntry(tierId) {
      return toWaitlistEntry(sql.findFirstWaitingEntry.get(tierId));
    },
    async listOffersExpiringAtOrBefore(cutoff) {
      return sql.listOffersExpiringAtOrBefore.all(cutoff).map(toWaitlistEntry);
    },
    // Compare-and-set, like transitionBooking.
    async transitionWaitlistEntry(fromStatus, entry) {
      const result = sql.transitionWaitlistEntry.run(
        entry.status,
        entry.offeredAt ?? null,
        entry.offerExpiresAt ?? null,
        entry.id,
        fromStatus,
      );
      return result.changes === 1 ? findWaitlistEntry(entry.id) : undefined;
    },

    close() {
      if (db.isOpen) db.close();
    },
  };
}

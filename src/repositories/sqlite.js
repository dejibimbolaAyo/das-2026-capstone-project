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
    checkedInAt: row.checked_in_at,
    refundAmountCents: row.refund_amount_cents,
  });

const toTicket = (row) =>
  row && {
    id: row.id,
    bookingRef: row.booking_ref,
    tokenHash: row.token_hash,
    createdAt: row.created_at,
    usedAt: row.used_at,
  };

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
  row &&
  withoutNulls({
    id: row.id,
    tierId: row.tier_id,
    userId: row.user_id,
    entryId: row.entry_id,
    quantity: row.quantity,
    status: row.status,
    offeredAt: row.offered_at,
    expiresAt: row.expires_at,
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
                             status, charge_id, created_at, paid_at, cancelled_at, checked_in_at, refund_amount_cents)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    findBookingByReference: db.prepare('SELECT * FROM bookings WHERE reference = ?'),
    listBookingsForUser: db.prepare('SELECT * FROM bookings WHERE user_id = ? ORDER BY created_at DESC, rowid DESC'),
    updateBooking: db.prepare(
      `UPDATE bookings SET status = ?, charge_id = ?, paid_at = ?, cancelled_at = ?, checked_in_at = ?, refund_amount_cents = ?
       WHERE reference = ?`,
    ),
    updateBookingIfStatus: db.prepare(
      `UPDATE bookings SET status = ?, charge_id = ?, paid_at = ?, cancelled_at = ?, checked_in_at = ?, refund_amount_cents = ?
       WHERE reference = ? AND status = ?`,
    ),
    listBookings: db.prepare('SELECT * FROM bookings ORDER BY created_at, rowid'),
    findActiveWaitlistEntry: db.prepare(
      "SELECT * FROM waitlist_entries WHERE tier_id = ? AND user_id = ? AND status IN ('waiting', 'offered')",
    ),
    insertWaitlistEntry: db.prepare(
      'INSERT INTO waitlist_entries (id, tier_id, user_id, quantity, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ),
    listWaitlistEntries: db.prepare(
      "SELECT * FROM waitlist_entries WHERE tier_id = ? AND status = 'waiting' ORDER BY created_at, rowid",
    ),
    nextWaitlistEntry: db.prepare(
      "SELECT * FROM waitlist_entries WHERE tier_id = ? AND status = 'waiting' ORDER BY created_at, rowid LIMIT 1",
    ),
    insertWaitlistOffer: db.prepare(
      `INSERT INTO waitlist_offers (id, tier_id, user_id, entry_id, quantity, status, offered_at, expires_at)
       VALUES (?, ?, ?, ?, ?, 'offered', ?, ?)`,
    ),
    findWaitlistOffer: db.prepare('SELECT * FROM waitlist_offers WHERE id = ?'),
    listWaitlistOffersForUser: db.prepare(
      'SELECT * FROM waitlist_offers WHERE user_id = ? ORDER BY offered_at DESC, rowid DESC',
    ),
    listExpiredWaitlistOffers: db.prepare(
      "SELECT * FROM waitlist_offers WHERE status = 'offered' AND expires_at <= ? ORDER BY expires_at, rowid",
    ),
    expireWaitlistOffer: db.prepare(
      "UPDATE waitlist_offers SET status = 'expired' WHERE id = ? AND status = 'offered' AND expires_at <= ?",
    ),
    markWaitlistEntry: db.prepare('UPDATE waitlist_entries SET status = ? WHERE id = ?'),
    acceptWaitlistOffer: db.prepare(
      "UPDATE waitlist_offers SET status = 'accepted' WHERE id = ? AND user_id = ? AND status = 'offered' AND expires_at > ?",
    ),
    insertTicket: db.prepare(
      'INSERT OR IGNORE INTO tickets (id, booking_ref, token_hash, created_at) VALUES (?, ?, ?, ?)',
    ),
    findTicketByBookingRef: db.prepare('SELECT * FROM tickets WHERE booking_ref = ?'),
    findTicketById: db.prepare('SELECT * FROM tickets WHERE id = ?'),
    insertEventStaff: db.prepare(
      "INSERT OR IGNORE INTO event_staff (event_id, user_id) SELECT ?, id FROM users WHERE id = ? AND role = 'staff'",
    ),
    isEventStaff: db.prepare('SELECT 1 FROM event_staff WHERE event_id = ? AND user_id = ?'),
    checkInTicket: db.prepare('UPDATE tickets SET used_at = ? WHERE id = ? AND booking_ref = ? AND used_at IS NULL'),
    markBookingCheckedIn: db.prepare(
      "UPDATE bookings SET status = 'checked_in', checked_in_at = ? WHERE reference = ? AND status = 'paid'",
    ),
  };

  function transaction(operation) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = operation();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function insertBookingRow(booking) {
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
      booking.checkedInAt ?? null,
      booking.refundAmountCents ?? null,
    );
    return findBooking(booking.reference);
  }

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
        booking.checkedInAt ?? null,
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
    async updateBooking(booking) {
      sql.updateBooking.run(
        booking.status,
        booking.chargeId ?? null,
        booking.paidAt ?? null,
        booking.cancelledAt ?? null,
        booking.checkedInAt ?? null,
        booking.refundAmountCents ?? null,
        booking.reference,
      );
      return findBooking(booking.reference);
    },
    async updateBookingIfStatus(booking, expectedStatus) {
      const result = sql.updateBookingIfStatus.run(
        booking.status,
        booking.chargeId ?? null,
        booking.paidAt ?? null,
        booking.cancelledAt ?? null,
        booking.checkedInAt ?? null,
        booking.refundAmountCents ?? null,
        booking.reference,
        expectedStatus,
      );
      return result.changes === 1 ? findBooking(booking.reference) : undefined;
    },
    async listBookings() {
      return sql.listBookings.all().map(toBooking);
    },

    async findActiveWaitlistEntry(tierId, userId) {
      return toWaitlistEntry(sql.findActiveWaitlistEntry.get(tierId, userId));
    },
    async insertWaitlistEntry(entry) {
      sql.ensureUser.run(entry.userId);
      try {
        sql.insertWaitlistEntry.run(entry.id, entry.tierId, entry.userId, entry.quantity, entry.status, entry.createdAt);
      } catch (error) {
        if (String(error.message).includes('waitlist_entries_active_user')) return undefined;
        throw error;
      }
      return toWaitlistEntry(sql.findActiveWaitlistEntry.get(entry.tierId, entry.userId));
    },
    async listWaitlistEntries(tierId) {
      return sql.listWaitlistEntries.all(tierId).map(toWaitlistEntry);
    },
    async createNextWaitlistOffer({ id, tierId, offeredAt, expiresAt }) {
      return transaction(() => {
        const entry = sql.nextWaitlistEntry.get(tierId);
        const tier = toTier(sql.findTier.get(tierId));
        if (!entry || !tier || tier.capacity - tier.sold < entry.quantity) return undefined;
        if (sql.reserveSeats.run(entry.quantity, tierId, entry.quantity).changes !== 1) return undefined;
        sql.markWaitlistEntry.run('offered', entry.id);
        sql.insertWaitlistOffer.run(id, tierId, entry.user_id, entry.id, entry.quantity, offeredAt, expiresAt);
        return toWaitlistOffer(sql.findWaitlistOffer.get(id));
      });
    },
    async findWaitlistOffer(id) {
      return toWaitlistOffer(sql.findWaitlistOffer.get(id));
    },
    async listWaitlistOffersForUser(userId) {
      return sql.listWaitlistOffersForUser.all(userId).map(toWaitlistOffer);
    },
    async listExpiredWaitlistOffers(now) {
      return sql.listExpiredWaitlistOffers.all(new Date(now).toISOString()).map(toWaitlistOffer);
    },
    async expireWaitlistOffer(id, now) {
      return transaction(() => {
        const offer = toWaitlistOffer(sql.findWaitlistOffer.get(id));
        const nowIso = new Date(now).toISOString();
        if (!offer || offer.status !== 'offered' || offer.expiresAt > nowIso) return undefined;
        if (sql.expireWaitlistOffer.run(id, nowIso).changes !== 1) return undefined;
        if (sql.releaseSeats.run(offer.quantity, offer.tierId, offer.quantity).changes !== 1) {
          throw new Error('Could not release expired offer seats');
        }
        if (offer.entryId) sql.markWaitlistEntry.run('expired', offer.entryId);
        return toWaitlistOffer(sql.findWaitlistOffer.get(id));
      });
    },
    async acceptWaitlistOffer(id, userId, booking, now) {
      return transaction(() => {
        const nowIso = new Date(now).toISOString();
        if (sql.acceptWaitlistOffer.run(id, userId, nowIso).changes !== 1) return undefined;
        const offer = toWaitlistOffer(sql.findWaitlistOffer.get(id));
        if (!offer) return undefined;
        sql.markWaitlistEntry.run('accepted', offer.entryId);
        return insertBookingRow(booking);
      });
    },

    async findTicketByBookingRef(bookingRef) {
      return toTicket(sql.findTicketByBookingRef.get(bookingRef));
    },
    async findTicketById(id) {
      return toTicket(sql.findTicketById.get(id));
    },
    async insertTicketIfAbsent(ticket) {
      sql.insertTicket.run(ticket.id, ticket.bookingRef, ticket.tokenHash, ticket.createdAt);
      return toTicket(sql.findTicketByBookingRef.get(ticket.bookingRef));
    },
    async assignEventStaff(eventId, userId) {
      return sql.insertEventStaff.run(eventId, userId).changes === 1 ||
        Boolean(sql.isEventStaff.get(eventId, userId));
    },
    async isEventStaff(eventId, userId) {
      return Boolean(sql.isEventStaff.get(eventId, userId));
    },
    async checkInTicket({ ticketId, bookingRef, checkedInAt }) {
      return transaction(() => {
        const ticket = sql.findTicketById.get(ticketId);
        if (!ticket || ticket.booking_ref !== bookingRef) return { status: 'invalid_ticket' };
        if (ticket.used_at !== null) return { status: 'already_used', checkedInAt: ticket.used_at };
        const booking = sql.findBookingByReference.get(bookingRef);
        if (!booking || booking.status !== 'paid') return { status: 'invalid_booking' };

        const ticketUpdated = sql.checkInTicket.run(checkedInAt, ticketId, bookingRef).changes === 1;
        if (!ticketUpdated) return { status: 'already_used', checkedInAt: ticket.used_at };
        const bookingUpdated = sql.markBookingCheckedIn.run(checkedInAt, bookingRef).changes === 1;
        if (!bookingUpdated) throw new Error('Booking changed during its atomic check-in');
        return { status: 'checked_in', checkedInAt };
      });
    },

    close() {
      if (db.isOpen) db.close();
    },
  };
}

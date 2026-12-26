import { getDatabase } from '../db/connection.js';
import { DomainError } from '../domain/errors.js';

export class SQLiteRepository {
  constructor(database = getDatabase()) {
    this.database = database;
  }

  ensureUser(userId) {
    this.database.prepare(
      'INSERT OR IGNORE INTO users (id, name) VALUES (?, ?)',
    ).run(userId, '');
  }

  async saveUser(user) {
    const result = this.database.prepare(`
      INSERT INTO users (id, name, email, password_hash, role)
      VALUES (?, '', ?, ?, ?)
      ON CONFLICT(email) DO NOTHING
    `).run(user.id, user.email, user.passwordHash, user.role);
    if (result.changes === 0) {
      throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
    }
    return user;
  }

  async findUserByEmail(email) {
    const row = this.database.prepare(`
      SELECT id, email, password_hash, role
      FROM users
      WHERE email = ?
    `).get(email);
    if (!row) return undefined;
    return {
      id: row.id,
      email: row.email,
      passwordHash: row.password_hash,
      role: row.role,
    };
  }

  async saveEvent(event) {
    this.ensureUser(event.organizerId);
    this.database.prepare(`
      INSERT INTO events (id, organizer_id, title, city, venue, starts_at, status)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        organizer_id = excluded.organizer_id,
        title = excluded.title,
        city = excluded.city,
        venue = excluded.venue,
        starts_at = excluded.starts_at,
        status = excluded.status
    `).run(
      event.id,
      event.organizerId,
      event.title,
      event.city,
      event.venue,
      event.startsAt,
      event.status,
    );
    return event;
  }

  async getEvent(id) {
    const row = this.database.prepare(`
      SELECT id, organizer_id, title, city, venue, starts_at, status
      FROM events
      WHERE id = ?
    `).get(id);
    if (!row) return undefined;
    const tiers = this.database.prepare(
      'SELECT id FROM ticket_tiers WHERE event_id = ?',
    ).all(row.id);
    return {
      id: row.id,
      organizerId: row.organizer_id,
      title: row.title,
      city: row.city,
      venue: row.venue,
      startsAt: row.starts_at,
      status: row.status,
      tierIds: tiers.map((tier) => tier.id),
    };
  }

  async listEvents() {
    const rows = this.database.prepare(`
      SELECT id, organizer_id, title, city, venue, starts_at, status
      FROM events
    `).all();
    return Promise.all(rows.map((row) => this.getEvent(row.id)));
  }

  async saveTier(tier) {
    this.database.prepare(`
      INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, sold)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        event_id = excluded.event_id,
        name = excluded.name,
        price_cents = excluded.price_cents,
        capacity = excluded.capacity,
        sold = excluded.sold
    `).run(
      tier.id,
      tier.eventId,
      tier.name,
      tier.priceCents,
      tier.capacity,
      tier.sold,
    );
    return tier;
  }

  async getTier(id) {
    const row = this.database.prepare(`
      SELECT id, event_id, name, price_cents, capacity, sold
      FROM ticket_tiers
      WHERE id = ?
    `).get(id);
    if (!row) return undefined;
    return {
      id: row.id,
      eventId: row.event_id,
      name: row.name,
      priceCents: row.price_cents,
      capacity: row.capacity,
      sold: row.sold,
    };
  }

  async reserveSeats(tierId, quantity) {
    const result = this.database.prepare(`
      UPDATE ticket_tiers
      SET sold = sold + ?
      WHERE id = ? AND sold + ? <= capacity
    `).run(quantity, tierId, quantity);
    if (result.changes !== 1) {
      throw new DomainError('SOLD_OUT', 'Ticket tier is sold out');
    }
    return this.getTier(tierId);
  }

  async releaseSeats(tierId, quantity) {
    const result = this.database.prepare(`
      UPDATE ticket_tiers
      SET sold = sold - ?
      WHERE id = ? AND sold >= ?
    `).run(quantity, tierId, quantity);
    return result.changes === 1;
  }

  async listTiers(eventId) {
    const rows = eventId
      ? this.database.prepare(`
          SELECT id, event_id, name, price_cents, capacity, sold
          FROM ticket_tiers
          WHERE event_id = ?
        `).all(eventId)
      : this.database.prepare(`
          SELECT id, event_id, name, price_cents, capacity, sold
          FROM ticket_tiers
        `).all();
    return rows.map((row) => ({
      id: row.id,
      eventId: row.event_id,
      name: row.name,
      priceCents: row.price_cents,
      capacity: row.capacity,
      sold: row.sold,
    }));
  }

  async saveBooking(booking) {
    this.ensureUser(booking.userId);
    this.database.prepare(`
      INSERT INTO bookings (
        id, reference, user_id, tier_id, quantity,
        amount_cents, status, created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        reference = excluded.reference,
        user_id = excluded.user_id,
        tier_id = excluded.tier_id,
        quantity = excluded.quantity,
        amount_cents = excluded.amount_cents,
        status = excluded.status,
        created_at = excluded.created_at
    `).run(
      booking.id,
      booking.reference,
      booking.userId,
      booking.tierId,
      booking.quantity,
      booking.amountCents,
      booking.status,
      booking.createdAt,
    );
    return booking;
  }

  rowToBooking(row) {
    if (!row) return undefined;
    return {
      id: row.id,
      reference: row.reference,
      userId: row.user_id,
      tierId: row.tier_id,
      quantity: row.quantity,
      amountCents: row.amount_cents,
      status: row.status,
      createdAt: row.created_at,
      ...(row.checked_in_at ? { checkedInAt: row.checked_in_at } : {}),
    };
  }

  async getBooking(id) {
    const row = this.database.prepare(`
      SELECT id, reference, user_id, tier_id, quantity,
             amount_cents, status, created_at, checked_in_at
      FROM bookings
      WHERE id = ?
    `).get(id);
    return this.rowToBooking(row);
  }

  async getBookingByReference(reference) {
    const row = this.database.prepare(`
      SELECT id, reference, user_id, tier_id, quantity,
             amount_cents, status, created_at, checked_in_at
      FROM bookings
      WHERE reference = ?
    `).get(reference);
    return this.rowToBooking(row);
  }

  async compareAndSetBookingStatus(reference, expectedStatus, nextStatus) {
    const result = this.database.prepare(`
      UPDATE bookings
      SET status = ?
      WHERE reference = ? AND status = ?
    `).run(nextStatus, reference, expectedStatus);
    return result.changes === 1;
  }

  async checkInBooking(reference, checkedInAt) {
    const result = this.database.prepare(`
      UPDATE bookings
      SET checked_in_at = ?
      WHERE reference = ? AND status = 'paid' AND checked_in_at IS NULL
    `).run(checkedInAt, reference);
    return result.changes === 1;
  }

  async transitionBookingStatus(reference, expectedStatus, nextStatus) {
    return this.compareAndSetBookingStatus(reference, expectedStatus, nextStatus);
  }

  async listBookings() {
    const rows = this.database.prepare(`
      SELECT id, reference, user_id, tier_id, quantity,
             amount_cents, status, created_at, checked_in_at
      FROM bookings
    `).all();
    return rows.map((row) => this.rowToBooking(row));
  }

  async createEvent(event) { return this.saveEvent(event); }
  async createTier(tier) { return this.saveTier(tier); }
  async createBooking(booking) { return this.saveBooking(booking); }
  async findEvent(id) { return this.getEvent(id); }
  async findTier(id) { return this.getTier(id); }
  async findBookingByReference(reference) { return this.getBookingByReference(reference); }
  async updateEvent(event) { return this.saveEvent(event); }
  async updateTier(tier) { return this.saveTier(tier); }
  async updateBooking(booking) { return this.saveBooking(booking); }
}

export function createSQLiteRepository(database) {
  return new SQLiteRepository(database);
}

export default SQLiteRepository;

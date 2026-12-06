// Build 5: SQLite repository with the exact same async methods as memory.js,
// plus atomic reserveSeats / releaseSeats to prevent overselling.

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
  row && {
    id: row.id,
    reference: row.reference,
    userId: row.user_id,
    tierId: row.tier_id,
    quantity: row.quantity,
    amountCents: row.amount_cents,
    status: row.status,
    createdAt: row.created_at,
    ...(row.paid_at ? { paidAt: row.paid_at } : {}),
  };

export function createSqliteRepository(db) {
  const ensureUser = db.prepare('INSERT OR IGNORE INTO users (id) VALUES (?)');

  const insertEventStmt = db.prepare(
    'INSERT INTO events (id, organizer_id, title, city, venue, starts_at, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  const getEventStmt = db.prepare('SELECT * FROM events WHERE id = ?');
  const updateEventStatusStmt = db.prepare('UPDATE events SET status = ? WHERE id = ?');
  const listEventsStmt = db.prepare('SELECT * FROM events');

  const insertTierStmt = db.prepare(
    'INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, sold) VALUES (?, ?, ?, ?, ?, ?)',
  );
  const getTierStmt = db.prepare('SELECT * FROM ticket_tiers WHERE id = ?');
  const updateTierSoldStmt = db.prepare('UPDATE ticket_tiers SET sold = ? WHERE id = ?');
  const listTiersByEventStmt = db.prepare('SELECT * FROM ticket_tiers WHERE event_id = ?');

  // Atomic seat reservation: succeeds ONLY if enough seats remain.
  const reserveSeatsStmt = db.prepare(
    'UPDATE ticket_tiers SET sold = sold + ? WHERE id = ? AND sold + ? <= capacity',
  );
  const releaseSeatsStmt = db.prepare(
    'UPDATE ticket_tiers SET sold = sold - ? WHERE id = ? AND sold >= ?',
  );

  const insertBookingStmt = db.prepare(
    'INSERT INTO bookings (id, reference, user_id, tier_id, quantity, amount_cents, status, created_at, paid_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  );
  const getBookingStmt = db.prepare('SELECT * FROM bookings WHERE reference = ?');
  const updateBookingStmt = db.prepare(
    'UPDATE bookings SET status = COALESCE(?, status), paid_at = COALESCE(?, paid_at) WHERE reference = ?',
  );

  return {
    async insertEvent(event) {
      ensureUser.run(event.organizerId);
      insertEventStmt.run(event.id, event.organizerId, event.title, event.city, event.venue, event.startsAt, event.status);
      return toEvent(getEventStmt.get(event.id));
    },
    async getEvent(id) {
      return toEvent(getEventStmt.get(id));
    },
    async updateEvent(id, patch) {
      if (patch.status !== undefined) updateEventStatusStmt.run(patch.status, id);
      return toEvent(getEventStmt.get(id));
    },
    async listEvents() {
      return listEventsStmt.all().map(toEvent);
    },

    async insertTier(tier) {
      insertTierStmt.run(tier.id, tier.eventId, tier.name, tier.priceCents, tier.capacity, tier.sold);
      return toTier(getTierStmt.get(tier.id));
    },
    async getTier(id) {
      return toTier(getTierStmt.get(id));
    },
    async updateTier(id, patch) {
      if (patch.sold !== undefined) updateTierSoldStmt.run(patch.sold, id);
      return toTier(getTierStmt.get(id));
    },
    async listTiersByEvent(eventId) {
      return listTiersByEventStmt.all(eventId).map(toTier);
    },

    async reserveSeats(tierId, quantity) {
      const result = reserveSeatsStmt.run(quantity, tierId, quantity);
      return result.changes === 1;
    },
    async releaseSeats(tierId, quantity) {
      const result = releaseSeatsStmt.run(quantity, tierId, quantity);
      return result.changes === 1;
    },

    async insertBooking(booking) {
      ensureUser.run(booking.userId);
      insertBookingStmt.run(
        booking.id,
        booking.reference,
        booking.userId,
        booking.tierId,
        booking.quantity,
        booking.amountCents,
        booking.status,
        booking.createdAt,
        booking.paidAt ?? null,
      );
      return toBooking(getBookingStmt.get(booking.reference));
    },
    async getBookingByReference(reference) {
      return toBooking(getBookingStmt.get(reference));
    },
    async updateBooking(reference, patch) {
      updateBookingStmt.run(patch.status ?? null, patch.paidAt ?? null, reference);
      return toBooking(getBookingStmt.get(reference));
    },

    async saveUser(user) {
      db.prepare(
        `INSERT INTO users (id, name, email, role, password_hash, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(user.id, user.name, user.email, user.role, user.passwordHash, user.createdAt);
      return user;
    },

    async getUserByEmail(email) {
      const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
      if (!row) return null;
      return {
        id: row.id,
        name: row.name,
        email: row.email,
        role: row.role,
        passwordHash: row.password_hash,
        createdAt: row.created_at,
      };
    },

    async getUserById(id) {
      const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
      if (!row) return null;
      return {
        id: row.id,
        name: row.name,
        email: row.email,
        role: row.role,
        passwordHash: row.password_hash,
        createdAt: row.created_at,
      };
    },

    async listBookingsByUser(userId) {
      const rows = db.prepare('SELECT * FROM bookings WHERE user_id = ? ORDER BY created_at DESC').all(userId);
      return rows.map((r) => ({
        reference: r.reference,
        userId: r.user_id,
        tierId: r.tier_id,
        quantity: r.quantity,
        amountCents: r.amount_cents,
        status: r.status,
        paymentId: r.payment_id ?? undefined,
        createdAt: r.created_at,
      }));
    },
    async listAllBookings() {
      const rows = db.prepare('SELECT * FROM bookings').all();
      return rows.map((r) => ({
        reference: r.reference,
        userId: r.user_id,
        tierId: r.tier_id,
        quantity: r.quantity,
        amountCents: r.amount_cents,
        status: r.status,
        paymentId: r.payment_id ?? undefined,
        createdAt: r.created_at,
      }));
    },

    async addWaitlistEntry(entry) {
      db.prepare(
        `INSERT INTO waitlist (id, tier_id, user_id, status, offer_expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(entry.id, entry.tierId, entry.userId, entry.status, entry.offerExpiresAt ?? null, entry.createdAt);
      return { ...entry };
    },

    async getWaitlistEntry(id) {
      const r = db.prepare('SELECT * FROM waitlist WHERE id = ?').get(id);
      if (!r) return null;
      return {
        id: r.id,
        tierId: r.tier_id,
        userId: r.user_id,
        status: r.status,
        offerExpiresAt: r.offer_expires_at ?? undefined,
        createdAt: r.created_at,
      };
    },

    async listWaitlistByTier(tierId) {
      const rows = db.prepare('SELECT * FROM waitlist WHERE tier_id = ? ORDER BY created_at ASC').all(tierId);
      return rows.map((r) => ({
        id: r.id,
        tierId: r.tier_id,
        userId: r.user_id,
        status: r.status,
        offerExpiresAt: r.offer_expires_at ?? undefined,
        createdAt: r.created_at,
      }));
    },

    async listWaitlistByUser(userId) {
      const rows = db.prepare('SELECT * FROM waitlist WHERE user_id = ? ORDER BY created_at DESC').all(userId);
      return rows.map((r) => ({
        id: r.id,
        tierId: r.tier_id,
        userId: r.user_id,
        status: r.status,
        offerExpiresAt: r.offer_expires_at ?? undefined,
        createdAt: r.created_at,
      }));
    },

    async listAllWaitlist() {
      const rows = db.prepare('SELECT * FROM waitlist ORDER BY created_at ASC').all();
      return rows.map((r) => ({
        id: r.id,
        tierId: r.tier_id,
        userId: r.user_id,
        status: r.status,
        offerExpiresAt: r.offer_expires_at ?? undefined,
        createdAt: r.created_at,
      }));
    },

    async updateWaitlistEntry(id, patch) {
      const cur = await this.getWaitlistEntry(id);
      if (!cur) return null;
      const next = { ...cur, ...patch };
      db.prepare('UPDATE waitlist SET status = ?, offer_expires_at = ? WHERE id = ?').run(
        next.status,
        next.offerExpiresAt ?? null,
        id,
      );
      return next;
    },
  };
}


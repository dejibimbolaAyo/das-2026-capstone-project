
import { database } from '../db/database.js';

export function createSQLiteRepository() {
  // Event statements
  const insertEvent = database.prepare(`
    INSERT INTO events (id, data)
    VALUES (?, ?)
  `);

  const getEvent = database.prepare(`
    SELECT data FROM events WHERE id = ?
  `);

  const getAllEvents = database.prepare(`
    SELECT data FROM events
  `);

  const updateEventStatement = database.prepare(`
    UPDATE events SET data = ? WHERE id = ?
  `);

  // Ticket tier statements
  const insertTier = database.prepare(`
    INSERT INTO tiers (id, event_id, data)
    VALUES (?, ?, ?)
  `);

  const getTier = database.prepare(`
    SELECT data FROM tiers WHERE id = ?
  `);

  const getEventTiers = database.prepare(`
    SELECT data FROM tiers WHERE event_id = ?
  `);

  const updateTierStatement = database.prepare(`
    UPDATE tiers SET data = ? WHERE id = ?
  `);

  // Booking statements
  const insertBooking = database.prepare(`
    INSERT INTO bookings (reference, id, tier_id, data)
    VALUES (?, ?, ?, ?)
  `);

  const getBooking = database.prepare(`
    SELECT data FROM bookings WHERE reference = ?
  `);

  const getAllBookings = database.prepare(`
    SELECT data FROM bookings
  `);

  const updateBookingStatement = database.prepare(`
    UPDATE bookings SET data = ? WHERE reference = ?
  `);

  // User statements
  const insertUser = database.prepare(`
    INSERT INTO users (id, email, password_hash, role, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);

  const getUserByEmailStatement = database.prepare(`
    SELECT id, email, password_hash, role, created_at
    FROM users WHERE email = ?
  `);

  const getUserByIdStatement = database.prepare(`
    SELECT id, email, role, created_at
    FROM users WHERE id = ?
  `);

  // Waitlist statements
  const insertWaitlistEntry = database.prepare(`
    INSERT INTO waitlist_entries (id, tier_id, user_id, status, created_at, data)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const getWaitlistEntry = database.prepare(`
    SELECT data FROM waitlist_entries WHERE id = ?
  `);

  const getWaitlistEntriesByTier = database.prepare(`
    SELECT data FROM waitlist_entries
    WHERE tier_id = ?
    ORDER BY created_at ASC, id ASC
  `);

  const updateWaitlistEntryStatement = database.prepare(`
    UPDATE waitlist_entries
    SET status = ?, data = ?
    WHERE id = ?
  `);

  // Check-in statement
  const checkInBookingStatement = database.prepare(`
    UPDATE bookings
    SET checked_in_at = ?, data = ?
    WHERE reference = ?
      AND checked_in_at IS NULL
      AND json_extract(data, '$.status') = 'paid'
  `);

  // Atomic booking creation
  function createBookingAtomically(tierId, userId, quantity, booking) {
    database.exec('BEGIN IMMEDIATE');

    try {
      const tierRow = getTier.get(tierId);

      if (!tierRow) {
        throw new Error('TICKET_TIER_NOT_FOUND');
      }

      const tier = JSON.parse(tierRow.data);

      if (tier.capacity - tier.sold < quantity) {
        throw new Error('SOLD_OUT');
      }

      tier.sold += quantity;

      updateTierStatement.run(JSON.stringify(tier), tierId);

      insertBooking.run(
        booking.reference,
        booking.id,
        booking.tierId,
        JSON.stringify(booking)
      );

      database.exec('COMMIT');

      return booking;
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }

  // Atomic booking cancellation and expiry
  function cancelBookingAtomically(reference, refundDetails = {}) {
    database.exec('BEGIN IMMEDIATE');

    try {
      const bookingRow = getBooking.get(reference);

      if (!bookingRow) {
        throw new Error('BOOKING_NOT_FOUND');
      }

      const booking = JSON.parse(bookingRow.data);

      if (!['pending', 'paid'].includes(booking.status)) {
        throw new Error('BOOKING_NOT_CANCELLABLE');
      }

      const tierRow = getTier.get(booking.tierId);

      if (!tierRow) {
        throw new Error('TICKET_TIER_NOT_FOUND');
      }

      const tier = JSON.parse(tierRow.data);

      if (tier.sold < booking.quantity) {
        throw new Error('INVALID_TICKET_INVENTORY');
      }

      // Release the reserved seats exactly once.
      tier.sold -= booking.quantity;

      if (booking.status === 'paid') {
        booking.status = 'refunded';
        booking.refundCents = refundDetails.refundCents;
        booking.refundReference = refundDetails.refundReference;
      } else {
        booking.status = 'cancelled';
      }

      booking.cancelledAt = new Date().toISOString();

      // Preserve the expiry timestamp when maintenance expires a booking.
      if (refundDetails.expiredAt) {
        booking.expiredAt = refundDetails.expiredAt;
      }

      updateTierStatement.run(JSON.stringify(tier), tier.id);

      updateBookingStatement.run(
        JSON.stringify(booking),
        reference
      );

      database.exec('COMMIT');

      return booking;
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }

  return {
    // Atomic booking creation
    async createBookingAtomically(tierId, userId, quantity, booking) {
      return createBookingAtomically(
        tierId,
        userId,
        quantity,
        booking
      );
    },

    // Atomic cancellation
    async cancelBookingAtomically(reference, refundDetails = {}) {
      return cancelBookingAtomically(reference, refundDetails);
    },

    // Events
    async createEvent(event) {
      insertEvent.run(event.id, JSON.stringify(event));
      return event;
    },

    async getEventById(id) {
      const row = getEvent.get(id);
      return row ? JSON.parse(row.data) : null;
    },

    async listEvents() {
      return getAllEvents.all().map((row) => JSON.parse(row.data));
    },

    async updateEvent(id, updates) {
      const event = await this.getEventById(id);

      if (!event) return null;

      const updatedEvent = { ...event, ...updates };

      updateEventStatement.run(
        JSON.stringify(updatedEvent),
        id
      );

      return updatedEvent;
    },

    // Ticket tiers
    async createTier(tier) {
      insertTier.run(
        tier.id,
        tier.eventId,
        JSON.stringify(tier)
      );

      return tier;
    },

    async getTierById(id) {
      const row = getTier.get(id);
      return row ? JSON.parse(row.data) : null;
    },

    async listTiersByEventId(eventId) {
      return getEventTiers.all(eventId).map(
        (row) => JSON.parse(row.data)
      );
    },

    async updateTier(id, updates) {
      const tier = await this.getTierById(id);

      if (!tier) return null;

      const updatedTier = { ...tier, ...updates };

      updateTierStatement.run(
        JSON.stringify(updatedTier),
        id
      );

      return updatedTier;
    },

    // Bookings
    async createBooking(booking) {
      insertBooking.run(
        booking.reference,
        booking.id,
        booking.tierId,
        JSON.stringify(booking)
      );

      return booking;
    },

    async getBookingByReference(reference) {
      const row = getBooking.get(reference);
      return row ? JSON.parse(row.data) : null;
    },

    async listBookings() {
      return getAllBookings.all().map(
        (row) => JSON.parse(row.data)
      );
    },

    async updateBooking(reference, updates) {
      const booking = await this.getBookingByReference(reference);

      if (!booking) return null;

      const updatedBooking = { ...booking, ...updates };

      updateBookingStatement.run(
        JSON.stringify(updatedBooking),
        reference
      );

      return updatedBooking;
    },

    // Atomic check-in
    async checkInBookingAtomically(reference, checkedInAt) {
      const booking = await this.getBookingByReference(reference);

      if (!booking) {
        return {
          success: false,
          reason: 'NOT_FOUND',
        };
      }

      if (booking.status !== 'paid') {
        return {
          success: false,
          reason: 'NOT_PAID',
          booking,
        };
      }

      if (booking.checkedInAt) {
        return {
          success: false,
          reason: 'ALREADY_CHECKED_IN',
          checkedInAt: booking.checkedInAt,
        };
      }

      const updatedBooking = {
        ...booking,
        checkedInAt,
      };

      const result = checkInBookingStatement.run(
        checkedInAt,
        JSON.stringify(updatedBooking),
        reference
      );

      if (Number(result.changes) !== 1) {
        const latest = await this.getBookingByReference(reference);

        return {
          success: false,
          reason: latest?.checkedInAt
            ? 'ALREADY_CHECKED_IN'
            : 'NOT_PAID',
          checkedInAt: latest?.checkedInAt,
        };
      }

      return {
        success: true,
        booking: updatedBooking,
      };
    },

    // Waitlist
    async createWaitlistEntry(entry) {
      insertWaitlistEntry.run(
        entry.id,
        entry.tierId,
        entry.userId,
        entry.status,
        entry.createdAt,
        JSON.stringify(entry)
      );

      return entry;
    },

    async getWaitlistEntryById(id) {
      const row = getWaitlistEntry.get(id);
      return row ? JSON.parse(row.data) : null;
    },

    async listWaitlistEntriesByTierId(tierId) {
      return getWaitlistEntriesByTier.all(tierId).map(
        (row) => JSON.parse(row.data)
      );
    },

    async updateWaitlistEntry(id, updates) {
      const entry = await this.getWaitlistEntryById(id);

      if (!entry) return null;

      const updatedEntry = { ...entry, ...updates };

      updateWaitlistEntryStatement.run(
        updatedEntry.status,
        JSON.stringify(updatedEntry),
        id
      );

      return updatedEntry;
    },

    // Atomic waitlist operations
    async offerWaitlistEntryAtomically(id, offerExpiresAt) {
      database.exec('BEGIN IMMEDIATE');

      try {
        const entryRow = getWaitlistEntry.get(id);

        if (!entryRow) {
          throw new Error('WAITLIST_ENTRY_NOT_FOUND');
        }

        const entry = JSON.parse(entryRow.data);

        if (entry.status !== 'waiting') {
          throw new Error('WAITLIST_ENTRY_NOT_WAITING');
        }

        const tierRow = getTier.get(entry.tierId);

        if (!tierRow) {
          throw new Error('TICKET_TIER_NOT_FOUND');
        }

        const tier = JSON.parse(tierRow.data);

        if (tier.capacity - tier.sold < entry.quantity) {
          database.exec('ROLLBACK');
          return null;
        }

        tier.sold += entry.quantity;
        entry.status = 'offered';
        entry.offeredAt = new Date().toISOString();
        entry.offerExpiresAt = offerExpiresAt;

        updateTierStatement.run(
          JSON.stringify(tier),
          tier.id
        );

        updateWaitlistEntryStatement.run(
          entry.status,
          JSON.stringify(entry),
          id
        );

        database.exec('COMMIT');

        return entry;
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
    },

    async acceptWaitlistOfferAtomically(id, booking, now) {
      database.exec('BEGIN IMMEDIATE');

      try {
        const entryRow = getWaitlistEntry.get(id);

        if (!entryRow) {
          throw new Error('WAITLIST_ENTRY_NOT_FOUND');
        }

        const entry = JSON.parse(entryRow.data);

        if (entry.status !== 'offered') {
          throw new Error('WAITLIST_OFFER_NOT_ACTIVE');
        }

        if (
          new Date(entry.offerExpiresAt).getTime() <=
          new Date(now).getTime()
        ) {
          throw new Error('OFFER_EXPIRED');
        }

        entry.status = 'accepted';
        entry.acceptedAt = now;

        insertBooking.run(
          booking.reference,
          booking.id,
          booking.tierId,
          JSON.stringify(booking)
        );

        updateWaitlistEntryStatement.run(
          entry.status,
          JSON.stringify(entry),
          id
        );

        database.exec('COMMIT');

        return booking;
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
    },

    async expireWaitlistOfferAtomically(id) {
      database.exec('BEGIN IMMEDIATE');

      try {
        const entryRow = getWaitlistEntry.get(id);

        if (!entryRow) {
          throw new Error('WAITLIST_ENTRY_NOT_FOUND');
        }

        const entry = JSON.parse(entryRow.data);

        if (entry.status !== 'offered') {
          database.exec('ROLLBACK');
          return false;
        }

        const tierRow = getTier.get(entry.tierId);

        if (!tierRow) {
          throw new Error('TICKET_TIER_NOT_FOUND');
        }

        const tier = JSON.parse(tierRow.data);

        if (tier.sold < entry.quantity) {
          throw new Error('INVALID_TICKET_INVENTORY');
        }

        tier.sold -= entry.quantity;
        entry.status = 'expired';
        entry.expiredAt = new Date().toISOString();

        updateTierStatement.run(
          JSON.stringify(tier),
          tier.id
        );

        updateWaitlistEntryStatement.run(
          entry.status,
          JSON.stringify(entry),
          id
        );

        database.exec('COMMIT');

        return true;
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
    },

    // Users
    async createUser(user) {
      insertUser.run(
        user.id,
        user.email,
        user.passwordHash,
        user.role,
        user.createdAt
      );

      return user;
    },

    async getUserByEmail(email) {
      const row = getUserByEmailStatement.get(email.toLowerCase());

      if (!row) return null;

      return {
        id: row.id,
        email: row.email,
        passwordHash: row.password_hash,
        role: row.role,
        createdAt: row.created_at,
      };
    },

    async getUserById(id) {
      const row = getUserByIdStatement.get(id);

      if (!row) return null;

      return {
        id: row.id,
        email: row.email,
        role: row.role,
        createdAt: row.created_at,
      };
    },

    async listBookingsByUserId(userId) {
      return getAllBookings.all()
        .map((row) => JSON.parse(row.data))
        .filter((booking) => booking.userId === userId);
    },
  };
}

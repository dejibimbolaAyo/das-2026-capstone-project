
import { database } from '../db/database.js';

export function createSQLiteRepository() {
  // Prepare database statements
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


  // Atomic booking transaction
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

  // Atomic cancellation transaction
  function cancelBookingAtomically(reference) {
    database.exec('BEGIN IMMEDIATE');

    try {
      const bookingRow = getBooking.get(reference);

      if (!bookingRow) {
        throw new Error('BOOKING_NOT_FOUND');
      }

      const booking = JSON.parse(bookingRow.data);
      if (booking.status !== 'pending') {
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

tier.sold -= booking.quantity;
      booking.status = 'cancelled';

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
        // Atomic booking
    async createBookingAtomically(tierId, userId, quantity, booking) {
      return createBookingAtomically(
        tierId,
        userId,
        quantity,
        booking
      );
    },
    // Atomic cancellation
async cancelBookingAtomically(reference) {
  return cancelBookingAtomically(reference);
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
      return getAllEvents.all().map(row => JSON.parse(row.data));
    },

    async updateEvent(id, updates) {
      const event = await this.getEventById(id);
      if (!event) return null;

      const updatedEvent = { ...event, ...updates };

      updateEventStatement.run(JSON.stringify(updatedEvent), id);

      return updatedEvent;
    },

    // Ticket tiers
    async createTier(tier) {
      insertTier.run(tier.id, tier.eventId, JSON.stringify(tier));
      return tier;
    },

    async getTierById(id) {
      const row = getTier.get(id);
      return row ? JSON.parse(row.data) : null;
    },

    async listTiersByEventId(eventId) {
      return getEventTiers.all(eventId).map(row => JSON.parse(row.data));
    },

    async updateTier(id, updates) {
      const tier = await this.getTierById(id);
      if (!tier) return null;

      const updatedTier = { ...tier, ...updates };

      updateTierStatement.run(JSON.stringify(updatedTier), id);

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
      return getAllBookings.all().map(row => JSON.parse(row.data));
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
  };
}

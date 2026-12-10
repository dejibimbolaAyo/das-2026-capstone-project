
export function createMemoryRepository() {
  const events = new Map();
  const tiers = new Map();
  const bookings = new Map();
  const users = new Map();
  const waitlistEntries = new Map();

  return {
    // Events
    async createEvent(event) {
      events.set(event.id, event);
      return event;
    },

    async getEventById(id) {
      return events.get(id) ?? null;
    },

    async listEvents() {
      return [...events.values()];
    },

    async updateEvent(id, updates) {
      const event = events.get(id);

      if (!event) return null;

      const updatedEvent = { ...event, ...updates };
      events.set(id, updatedEvent);

      return updatedEvent;
    },

    // Ticket tiers
    async createTier(tier) {
      tiers.set(tier.id, tier);
      return tier;
    },

    async getTierById(id) {
      return tiers.get(id) ?? null;
    },

    async listTiersByEventId(eventId) {
      return [...tiers.values()].filter(
        (tier) => tier.eventId === eventId
      );
    },

    async updateTier(id, updates) {
      const tier = tiers.get(id);

      if (!tier) return null;

      const updatedTier = { ...tier, ...updates };
      tiers.set(id, updatedTier);

      return updatedTier;
    },

    // Bookings
    async createBooking(booking) {
      bookings.set(booking.reference, booking);
      return booking;
    },

    async getBookingByReference(reference) {
      return bookings.get(reference) ?? null;
    },

    async listBookings() {
      return [...bookings.values()];
    },

    async updateBooking(reference, updates) {
      const booking = bookings.get(reference);

      if (!booking) return null;

      const updatedBooking = { ...booking, ...updates };
      bookings.set(reference, updatedBooking);

      return updatedBooking;
    },

    async checkInBookingAtomically(reference, checkedInAt) {
      const booking = bookings.get(reference);

      if (!booking) {
        return { success: false, reason: 'NOT_FOUND' };
      }

      if (booking.status !== 'paid') {
        return { success: false, reason: 'NOT_PAID' };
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

      bookings.set(reference, updatedBooking);

      return {
        success: true,
        booking: updatedBooking,
      };
    },

    async cancelBookingAtomically(reference, refundDetails = {}) {
      const booking = bookings.get(reference);

      if (!booking) {
        throw new Error('BOOKING_NOT_FOUND');
      }

      if (!['pending', 'paid'].includes(booking.status)) {
        throw new Error('BOOKING_NOT_CANCELLABLE');
      }

      const tier = tiers.get(booking.tierId);

      if (!tier || tier.sold < booking.quantity) {
        throw new Error('INVALID_TICKET_INVENTORY');
      }

      tier.sold -= booking.quantity;

      const updatedBooking = {
        ...booking,
        status: booking.status === 'paid' ? 'refunded' : 'cancelled',
        cancelledAt: new Date().toISOString(),
      };

      // Save the expiry timestamp when a pending booking expires.
      if (refundDetails.expiredAt) {
        updatedBooking.expiredAt = refundDetails.expiredAt;
      }

      if (booking.status === 'paid') {
        updatedBooking.refundCents = refundDetails.refundCents;
        updatedBooking.refundReference = refundDetails.refundReference;
      }

      tiers.set(tier.id, tier);
      bookings.set(reference, updatedBooking);

      return updatedBooking;
    },

    // Waitlist
    async createWaitlistEntry(entry) {
      waitlistEntries.set(entry.id, entry);
      return entry;
    },

    async getWaitlistEntryById(id) {
      return waitlistEntries.get(id) ?? null;
    },

    async listWaitlistEntriesByTierId(tierId) {
      return [...waitlistEntries.values()]
        .filter((entry) => entry.tierId === tierId)
        .sort(
          (a, b) =>
            a.createdAt.localeCompare(b.createdAt) ||
            a.id.localeCompare(b.id)
        );
    },

    async updateWaitlistEntry(id, updates) {
      const entry = waitlistEntries.get(id);

      if (!entry) return null;

      const updatedEntry = { ...entry, ...updates };
      waitlistEntries.set(id, updatedEntry);

      return updatedEntry;
    },

    // Atomic waitlist operations
    async offerWaitlistEntryAtomically(id, offerExpiresAt) {
      const entry = waitlistEntries.get(id);

      if (!entry || entry.status !== 'waiting') return null;

      const tier = tiers.get(entry.tierId);

      if (!tier) {
        throw new Error('TICKET_TIER_NOT_FOUND');
      }

      if (tier.capacity - tier.sold < entry.quantity) {
        return null;
      }

      tier.sold += entry.quantity;
      entry.status = 'offered';
      entry.offeredAt = new Date().toISOString();
      entry.offerExpiresAt = offerExpiresAt;

      tiers.set(tier.id, tier);
      waitlistEntries.set(id, entry);

      return entry;
    },

    async acceptWaitlistOfferAtomically(id, booking, now) {
      const entry = waitlistEntries.get(id);

      if (!entry || entry.status !== 'offered') {
        throw new Error('WAITLIST_OFFER_NOT_ACTIVE');
      }

      if (
        new Date(entry.offerExpiresAt).getTime() <=
        new Date(now).getTime()
      ) {
        throw new Error('OFFER_EXPIRED');
      }

      if (bookings.has(booking.reference)) {
        throw new Error('BOOKING_ALREADY_EXISTS');
      }

      entry.status = 'accepted';
      entry.acceptedAt = now;

      bookings.set(booking.reference, booking);
      waitlistEntries.set(id, entry);

      return booking;
    },

    async expireWaitlistOfferAtomically(id) {
      const entry = waitlistEntries.get(id);

      if (!entry || entry.status !== 'offered') {
        return false;
      }

      const tier = tiers.get(entry.tierId);

      if (!tier) {
        throw new Error('TICKET_TIER_NOT_FOUND');
      }

      if (tier.sold < entry.quantity) {
        throw new Error('INVALID_TICKET_INVENTORY');
      }

      tier.sold -= entry.quantity;
      entry.status = 'expired';
      entry.expiredAt = new Date().toISOString();

      tiers.set(tier.id, tier);
      waitlistEntries.set(id, entry);

      return true;
    },

    // Users
    async createUser(user) {
      users.set(user.id, user);
      return user;
    },

    async getUserByEmail(email) {
      return (
        [...users.values()].find(
          (user) =>
            user.email.toLowerCase() === email.toLowerCase()
        ) ?? null
      );
    },

    async getUserById(id) {
      const user = users.get(id);

      if (!user) return null;

      const { passwordHash, ...safeUser } = user;
      return safeUser;
    },

    async listBookingsByUserId(userId) {
      return [...bookings.values()].filter(
        (booking) => booking.userId === userId
      );
    },
  };
}

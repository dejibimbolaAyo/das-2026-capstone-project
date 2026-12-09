// Build 4: a repository that keeps everything in memory.
// It only reads and writes. Every rule lives in the services.
// Build 5 adds src/repositories/sqlite.js with the same async methods. The
// server uses SQLite; this one stays for fast tests and comparison.
//
// Records are copied in and out, so a caller can never change stored data by
// editing an object it was handed. That is how a real database behaves too.

const copy = (record) => (record === undefined ? undefined : structuredClone(record));

export function createMemoryRepository() {
  const users = new Map(); // userId -> user
  const events = new Map(); // eventId -> event
  const tiers = new Map(); // tierId -> tier
  const bookings = new Map(); // reference -> booking  (O(1) lookup by reference)
  const waitlistEntries = new Map(); // `${tierId}:${userId}` -> entry
  const waitlistOffers = new Map(); // offerId -> offer

  return {
    async insertUser(user) {
      if ([...users.values()].some((existing) => existing.email === user.email)) {
        throw new Error('UNIQUE constraint failed: users.email');
      }
      users.set(user.id, copy(user));
      return copy(user);
    },
    async findUserByEmail(email) {
      return copy([...users.values()].find((user) => user.email === email));
    },
    async findUserById(id) {
      return copy(users.get(id));
    },

    async insertEvent(event) {
      events.set(event.id, copy(event));
      return copy(event);
    },
    async findEvent(id) {
      return copy(events.get(id));
    },
    async updateEvent(event) {
      events.set(event.id, copy(event));
      return copy(event);
    },
    async listEvents() {
      return [...events.values()].map(copy);
    },
    async listEventsByOrganizer(organizerId) {
      return [...events.values()].filter((event) => event.organizerId === organizerId).map(copy);
    },

    async insertTier(tier) {
      tiers.set(tier.id, copy(tier));
      return copy(tier);
    },
    async findTier(id) {
      return copy(tiers.get(id));
    },
    async updateTier(tier) {
      tiers.set(tier.id, copy(tier));
      return copy(tier);
    },
    async listTiersForEvent(eventId) {
      return [...tiers.values()].filter((tier) => tier.eventId === eventId).map(copy);
    },

    // The same contract as sqlite.js: check and take the seats in one step.
    // There is no `await` between the check and the change, and JavaScript
    // runs one piece of code at a time, so no other request can get in between.
    async reserveSeats(tierId, quantity) {
      const tier = tiers.get(tierId);
      if (!tier || tier.sold + quantity > tier.capacity) return false;
      tier.sold += quantity;
      return true;
    },
    async releaseSeats(tierId, quantity) {
      const tier = tiers.get(tierId);
      if (!tier || tier.sold < quantity) return false;
      tier.sold -= quantity;
      return true;
    },

    async insertBooking(booking) {
      bookings.set(booking.reference, copy(booking));
      return copy(booking);
    },
    async findBookingByReference(reference) {
      return copy(bookings.get(reference));
    },
    async listBookingsForUser(userId) {
      // Newest first, the same order as sqlite.js.
      return [...bookings.values()].filter((booking) => booking.userId === userId).reverse().map(copy);
    },
    async updateBooking(booking) {
      bookings.set(booking.reference, copy(booking));
      return copy(booking);
    },
    async checkInBooking(reference, eventId, checkedInAt) {
      const booking = bookings.get(reference);
      if (!booking) return { outcome: 'invalid' };
      if (booking.checkedInAt) return { outcome: 'duplicate', checkedInAt: booking.checkedInAt };
      if (booking.status !== 'paid' || booking.eventId !== eventId) return { outcome: 'invalid' };
      bookings.set(reference, copy({ ...booking, status: 'checked_in', checkedInAt }));
      return { outcome: 'checked_in', checkedInAt };
    },
    async transitionBooking(reference, expectedStatus, changes) {
      const booking = bookings.get(reference);
      if (!booking || booking.status !== expectedStatus) return false;
      bookings.set(reference, copy({ ...booking, ...changes }));
      return true;
    },
    async listPendingBookingsOlderThan(isoCutoff) {
      return [...bookings.values()]
        .filter((booking) => booking.status === 'pending' && booking.createdAt < isoCutoff)
        .map(copy);
    },

    async insertWaitlistEntry(entry) {
      waitlistEntries.set(`${entry.tierId}:${entry.userId}`, copy(entry));
      return copy(entry);
    },
    async findWaitlistEntry(tierId, userId) {
      return copy(waitlistEntries.get(`${tierId}:${userId}`));
    },
    async listWaitlistEntries(tierId) {
      return [...waitlistEntries.values()].filter((entry) => entry.tierId === tierId).map(copy);
    },
    async removeWaitlistEntry(tierId, userId) {
      return waitlistEntries.delete(`${tierId}:${userId}`);
    },
    async insertWaitlistOffer(offer) {
      waitlistOffers.set(offer.id, copy(offer));
      return copy(offer);
    },
    async findWaitlistOffer(id) {
      return copy(waitlistOffers.get(id));
    },
    async updateWaitlistOffer(offer) {
      waitlistOffers.set(offer.id, copy(offer));
      return copy(offer);
    },
    async listWaitlistOffers(tierId, status) {
      return [...waitlistOffers.values()].filter((offer) =>
        offer.tierId === tierId && (!status || offer.status === status)).map(copy);
    },

    close() {},
  };
}

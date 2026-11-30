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
  const waitlistEntries = new Map(); // entryId -> waitlist entry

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
      if (!booking || booking.eventId !== eventId || booking.status !== 'paid') return false;
      bookings.set(reference, { ...booking, status: 'checked_in', checkedInAt });
      return true;
    },
    async listPendingBookings() {
      return [...bookings.values()].filter((booking) => booking.status === 'pending').map(copy);
    },
    async insertWaitlistEntry(entry) {
      const existing = [...waitlistEntries.values()].find(
        (item) => item.tierId === entry.tierId && item.userId === entry.userId,
      );
      if (existing) throw new Error('UNIQUE constraint failed: waitlist_entries.tier_id, waitlist_entries.user_id');
      waitlistEntries.set(entry.id, copy(entry));
      return copy(waitlistEntries.get(entry.id));
    },
    async findWaitlistEntry(tierId, userId) {
      return copy([...waitlistEntries.values()].find((item) => item.tierId === tierId && item.userId === userId));
    },
    async findWaitlistEntryById(id) {
      return copy(waitlistEntries.get(id));
    },
    async listWaitlistEntries(tierId) {
      return [...waitlistEntries.values()]
        .filter((item) => item.tierId === tierId && item.status === 'waiting')
        .sort((a, b) => a.joinedAt.localeCompare(b.joinedAt))
        .map(copy);
    },
    async listWaitlistForUser(userId) {
      return [...waitlistEntries.values()].filter((item) => item.userId === userId).map(copy);
    },
    async offerWaitlistEntry(entryId, offerExpiresAt) {
      const entry = waitlistEntries.get(entryId);
      if (!entry || entry.status !== 'waiting') return false;
      waitlistEntries.set(entryId, { ...entry, status: 'offered', offerExpiresAt });
      return true;
    },
    async updateWaitlistEntry(entry) {
      waitlistEntries.set(entry.id, copy(entry));
      return copy(waitlistEntries.get(entry.id));
    },
    async listExpiredWaitlistOffers(nowIso) {
      return [...waitlistEntries.values()]
        .filter((item) => item.status === 'offered' && item.offerExpiresAt <= nowIso)
        .map(copy);
    },

    close() {},
  };
}

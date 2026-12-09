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
  const staffAssignments = new Set(); // 'eventId|userId'
  const events = new Map(); // eventId -> event
  const tiers = new Map(); // tierId -> tier
  const bookings = new Map(); // reference -> booking  (O(1) lookup by reference)
  const entries = new Map(); // id -> waitlist entry, in the order people joined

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
    // Edit name, price and capacity ONLY. `sold` is never touched, and capacity
    // may not drop below it. Same contract as sqlite.js: true if it changed.
    async updateTierDetails(tierId, { name, priceCents, capacity }) {
      const tier = tiers.get(tierId);
      if (!tier || capacity < tier.sold) return false;
      Object.assign(tier, { name, priceCents, capacity });
      return true;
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
    // Every booking for one event, newest first (same order as sqlite.js).
    async listBookingsForEvent(eventId) {
      return [...bookings.values()].filter((booking) => booking.eventId === eventId).reverse().map(copy);
    },
    async updateBooking(booking) {
      bookings.set(booking.reference, copy(booking));
      return copy(booking);
    },

    // Compare-and-set, like sqlite.js: true only for the call that really moved it.
    async transitionBooking(reference, from, { status, cancelledAt, refundCents }) {
      const booking = bookings.get(reference);
      if (!booking || booking.status !== from) return false;
      booking.status = status;
      if (cancelledAt === undefined || cancelledAt === null) delete booking.cancelledAt;
      else booking.cancelledAt = cancelledAt;
      if (refundCents === undefined || refundCents === null) delete booking.refundCents;
      else booking.refundCents = refundCents;
      return true;
    },
    // Same contract as sqlite.js: true only for the call that really admitted it.
    async checkInBooking(reference, checkedInAt) {
      const booking = bookings.get(reference);
      if (!booking || booking.status !== 'paid') return false;
      booking.status = 'checked_in';
      booking.checkedInAt = checkedInAt;
      return true;
    },
    async assignStaff(eventId, userId) {
      staffAssignments.add(`${eventId}|${userId}`);
    },
    async listEventsForStaff(userId) {
      return [...events.values()]
        .filter((event) => staffAssignments.has(`${event.id}|${userId}`))
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
        .map(copy);
    },
    async isStaffAssigned(eventId, userId) {
      return staffAssignments.has(`${eventId}|${userId}`);
    },
    async listPendingBookingsBefore(isoTime) {
      return [...bookings.values()]
        .filter((booking) => booking.status === 'pending' && booking.createdAt <= isoTime)
        .map(copy);
    },

    async insertWaitlistEntry(entry) {
      const active = [...entries.values()].find(
        (e) => e.tierId === entry.tierId && e.userId === entry.userId && ['waiting', 'offered'].includes(e.status),
      );
      if (active) throw new Error('UNIQUE constraint failed: waitlist_entries.tier_id, waitlist_entries.user_id');
      entries.set(entry.id, copy(entry));
      return copy(entry);
    },
    async findWaitlistEntry(id) {
      return copy(entries.get(id));
    },
    async findActiveWaitlistEntry(tierId, userId) {
      return copy(
        [...entries.values()].find(
          (e) => e.tierId === tierId && e.userId === userId && ['waiting', 'offered'].includes(e.status),
        ),
      );
    },
    async listWaitingForTier(tierId) {
      return [...entries.values()].filter((e) => e.tierId === tierId && e.status === 'waiting').map(copy);
    },
    async listWaitlistForUser(userId) {
      return [...entries.values()]
        .filter((e) => e.userId === userId && ['waiting', 'offered'].includes(e.status))
        .map(copy);
    },
    async listOffersExpiredBefore(isoTime) {
      return [...entries.values()]
        .filter((e) => e.status === 'offered' && e.offerExpiresAt <= isoTime)
        .map(copy);
    },
    async transitionWaitlistEntry(id, from, { status, offeredAt, offerExpiresAt }) {
      const entry = entries.get(id);
      if (!entry || entry.status !== from) return false;
      entry.status = status;
      if (offeredAt) entry.offeredAt = offeredAt;
      else delete entry.offeredAt;
      if (offerExpiresAt) entry.offerExpiresAt = offerExpiresAt;
      else delete entry.offerExpiresAt;
      return true;
    },

    close() {},
  };
}

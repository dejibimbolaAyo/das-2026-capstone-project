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
  const waitlist = new Map(); // entryId -> waitlist entry, in the order people joined
  const ACTIVE_ENTRY = new Set(['waiting', 'offered']);
  const staffAssignments = []; // { eventId, userId, assignedAt }, in the order they were made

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
    // Newest first, the same order as sqlite.js.
    async listEventsByOrganizerPage(organizerId, { limit, offset }) {
      return [...events.values()]
        .filter((event) => event.organizerId === organizerId)
        .reverse()
        .slice(offset, offset + limit)
        .map(copy);
    },
    async countEventsByOrganizer(organizerId) {
      return [...events.values()].filter((event) => event.organizerId === organizerId).length;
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
    async listBookingsForUserPage(userId, { limit, offset }) {
      return [...bookings.values()]
        .filter((booking) => booking.userId === userId)
        .reverse()
        .slice(offset, offset + limit)
        .map(copy);
    },
    async countBookingsForUser(userId) {
      return [...bookings.values()].filter((booking) => booking.userId === userId).length;
    },
    async listPendingBookingsCreatedAtOrBefore(cutoff) {
      return [...bookings.values()]
        .filter((booking) => booking.status === 'pending' && booking.createdAt <= cutoff)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map(copy);
    },
    // The same contract as sqlite.js: change the booking only if it still has
    // the status the caller read. No `await` between the check and the change.
    async transitionBooking(fromStatus, booking) {
      if (bookings.get(booking.reference)?.status !== fromStatus) return undefined;
      bookings.set(booking.reference, copy(booking));
      return copy(booking);
    },

    // The same contract as sqlite.js.
    async assignStaff(assignment) {
      const exists = staffAssignments.some(
        (existing) => existing.eventId === assignment.eventId && existing.userId === assignment.userId,
      );
      if (exists) return false;
      staffAssignments.push(copy(assignment));
      return true;
    },
    async isStaffAssigned(eventId, userId) {
      return staffAssignments.some((existing) => existing.eventId === eventId && existing.userId === userId);
    },
    async listStaffForEvent(eventId) {
      return staffAssignments
        .filter((assignment) => assignment.eventId === eventId)
        .map((assignment) => copy(users.get(assignment.userId)));
    },
    async listEventsForStaff(userId) {
      return staffAssignments
        .filter((assignment) => assignment.userId === userId)
        .map((assignment) => copy(events.get(assignment.eventId)));
    },

    async insertWaitlistEntry(entry) {
      const alreadyInLine = [...waitlist.values()].some(
        (existing) =>
          existing.tierId === entry.tierId && existing.userId === entry.userId && ACTIVE_ENTRY.has(existing.status),
      );
      if (alreadyInLine) return undefined;
      waitlist.set(entry.id, copy(entry));
      return copy(entry);
    },
    async findWaitlistEntry(id) {
      return copy(waitlist.get(id));
    },
    async listWaitlistForUser(userId) {
      return [...waitlist.values()].filter((entry) => entry.userId === userId).reverse().map(copy);
    },
    async listWaitlistForUserPage(userId, { limit, offset }) {
      return [...waitlist.values()]
        .filter((entry) => entry.userId === userId)
        .reverse()
        .slice(offset, offset + limit)
        .map(copy);
    },
    async countWaitlistForUser(userId) {
      return [...waitlist.values()].filter((entry) => entry.userId === userId).length;
    },
    async findFirstWaitingEntry(tierId) {
      return copy([...waitlist.values()].find((entry) => entry.tierId === tierId && entry.status === 'waiting'));
    },
    async listOffersExpiringAtOrBefore(cutoff) {
      return [...waitlist.values()]
        .filter((entry) => entry.status === 'offered' && entry.offerExpiresAt <= cutoff)
        .map(copy);
    },
    async transitionWaitlistEntry(fromStatus, entry) {
      if (waitlist.get(entry.id)?.status !== fromStatus) return undefined;
      waitlist.set(entry.id, copy(entry));
      return copy(entry);
    },

    close() {},
  };
}

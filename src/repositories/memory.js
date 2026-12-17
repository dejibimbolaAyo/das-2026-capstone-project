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
  const tickets = new Map(); // ticket id -> issued ticket
  const ticketIdsByBooking = new Map(); // one ticket per booking
  const eventStaff = new Set(); // `${eventId}:${userId}`
  const waitlistEntries = new Map();
  const waitlistOffers = new Map();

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
    async updateBookingIfStatus(booking, expectedStatus) {
      const current = bookings.get(booking.reference);
      if (!current || current.status !== expectedStatus) return undefined;
      bookings.set(booking.reference, copy(booking));
      return copy(booking);
    },
    async listBookings() {
      return [...bookings.values()].map(copy);
    },

    async findActiveWaitlistEntry(tierId, userId) {
      return copy([...waitlistEntries.values()].find((entry) =>
        entry.tierId === tierId && entry.userId === userId && ['waiting', 'offered'].includes(entry.status),
      ));
    },
    async insertWaitlistEntry(entry) {
      const active = [...waitlistEntries.values()].some((existing) =>
        existing.tierId === entry.tierId && existing.userId === entry.userId && ['waiting', 'offered'].includes(existing.status),
      );
      if (active) return undefined;
      waitlistEntries.set(entry.id, copy(entry));
      return copy(entry);
    },
    async listWaitlistEntries(tierId) {
      return [...waitlistEntries.values()]
        .filter((entry) => entry.tierId === tierId && entry.status === 'waiting')
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map(copy);
    },
    async createNextWaitlistOffer({ id, tierId, offeredAt, expiresAt }) {
      const tier = tiers.get(tierId);
      const entry = [...waitlistEntries.values()]
        .filter((item) => item.tierId === tierId && item.status === 'waiting')
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
      if (!tier || !entry || tier.capacity - tier.sold < entry.quantity) return undefined;
      tier.sold += entry.quantity;
      entry.status = 'offered';
      const offer = {
        id,
        tierId,
        userId: entry.userId,
        entryId: entry.id,
        quantity: entry.quantity,
        status: 'offered',
        offeredAt,
        expiresAt,
      };
      waitlistOffers.set(id, copy(offer));
      return copy(offer);
    },
    async findWaitlistOffer(id) {
      return copy(waitlistOffers.get(id));
    },
    async listWaitlistOffersForUser(userId) {
      return [...waitlistOffers.values()]
        .filter((offer) => offer.userId === userId)
        .sort((a, b) => b.offeredAt.localeCompare(a.offeredAt))
        .map(copy);
    },
    async listExpiredWaitlistOffers(now) {
      const nowMs = new Date(now).getTime();
      return [...waitlistOffers.values()]
        .filter((offer) => offer.status === 'offered' && new Date(offer.expiresAt).getTime() <= nowMs)
        .map(copy);
    },
    async expireWaitlistOffer(id, now) {
      const offer = waitlistOffers.get(id);
      if (!offer || offer.status !== 'offered' || new Date(offer.expiresAt).getTime() > new Date(now).getTime()) return undefined;
      const tier = tiers.get(offer.tierId);
      if (!tier || tier.sold < offer.quantity) return undefined;
      offer.status = 'expired';
      tier.sold -= offer.quantity;
      const entry = waitlistEntries.get(offer.entryId);
      if (entry) entry.status = 'expired';
      return copy(offer);
    },
    async acceptWaitlistOffer(id, userId, booking, now) {
      const offer = waitlistOffers.get(id);
      if (!offer || offer.userId !== userId || offer.status !== 'offered' ||
          new Date(offer.expiresAt).getTime() <= new Date(now).getTime()) return undefined;
      offer.status = 'accepted';
      const entry = waitlistEntries.get(offer.entryId);
      if (entry) entry.status = 'accepted';
      bookings.set(booking.reference, copy(booking));
      return copy(booking);
    },

    async findTicketByBookingRef(bookingRef) {
      const id = ticketIdsByBooking.get(bookingRef);
      return copy(tickets.get(id));
    },
    async findTicketById(id) {
      return copy(tickets.get(id));
    },
    async insertTicketIfAbsent(ticket) {
      const existingId = ticketIdsByBooking.get(ticket.bookingRef);
      if (existingId) return copy(tickets.get(existingId));
      tickets.set(ticket.id, copy({ ...ticket, usedAt: null }));
      ticketIdsByBooking.set(ticket.bookingRef, ticket.id);
      return copy(tickets.get(ticket.id));
    },
    async assignEventStaff(eventId, userId) {
      if (users.get(userId)?.role !== 'staff' || !events.has(eventId)) return false;
      eventStaff.add(`${eventId}:${userId}`);
      return true;
    },
    async isEventStaff(eventId, userId) {
      return eventStaff.has(`${eventId}:${userId}`);
    },
    async checkInTicket({ ticketId, bookingRef, checkedInAt }) {
      const ticket = tickets.get(ticketId);
      if (!ticket || ticket.bookingRef !== bookingRef) return { status: 'invalid_ticket' };
      if (ticket.usedAt) return { status: 'already_used', checkedInAt: ticket.usedAt };
      const booking = bookings.get(bookingRef);
      if (!booking || booking.status !== 'paid') return { status: 'invalid_booking' };
      ticket.usedAt = checkedInAt;
      booking.status = 'checked_in';
      booking.checkedInAt = checkedInAt;
      return { status: 'checked_in', checkedInAt };
    },

    close() {},
  };
}

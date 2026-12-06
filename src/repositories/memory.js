// Build 4 + Build 5: the data layer, held in memory.
// Every method is async, matching sqlite.js. A repository only saves and loads:
// it makes NO business decisions and hands out COPIES.

const copy = (value) => (value === undefined ? undefined : structuredClone(value));

export function createMemoryRepository() {
  const events = new Map(); // id -> event
  const tiers = new Map(); // id -> tier
  const bookings = new Map(); // reference -> booking (a Map: O(1) lookup)
  const users = new Map();
  const waitlist = [];

  return {
    async insertEvent(event) {
      events.set(event.id, copy(event));
      return copy(event);
    },
    async getEvent(id) {
      return copy(events.get(id));
    },
    async updateEvent(id, patch) {
      const current = events.get(id);
      if (!current) return undefined;
      Object.assign(current, patch);
      return copy(current);
    },
    async listEvents() {
      return [...events.values()].map(copy);
    },

    async insertTier(tier) {
      tiers.set(tier.id, copy(tier));
      return copy(tier);
    },
    async getTier(id) {
      return copy(tiers.get(id));
    },
    async updateTier(id, patch) {
      const current = tiers.get(id);
      if (!current) return undefined;
      Object.assign(current, patch);
      return copy(current);
    },
    async listTiersByEvent(eventId) {
      return [...tiers.values()].filter((tier) => tier.eventId === eventId).map(copy);
    },
    async reserveSeats(tierId, quantity) {
      const current = tiers.get(tierId);
      if (!current || current.sold + quantity > current.capacity) return false;
      current.sold += quantity;
      return true;
    },
    async releaseSeats(tierId, quantity) {
      const current = tiers.get(tierId);
      if (!current || current.sold < quantity) return false;
      current.sold -= quantity;
      return true;
    },

    async insertBooking(booking) {
      bookings.set(booking.reference, copy(booking));
      return copy(booking);
    },
    async getBookingByReference(reference) {
      return copy(bookings.get(reference));
    },
    async updateBooking(reference, patch) {
      const current = bookings.get(reference);
      if (!current) return undefined;
      Object.assign(current, patch);
      return copy(current);
    },
    async saveUser(user) {
    users.set(user.id, { ...user });
    return { ...user };
    },

    async getUserByEmail(email) {
    for (const u of users.values()) {
        if (u.email === email) return { ...u };
    }
    return null;
    },

    async getUserById(id) {
    const u = users.get(id);
    return u ? { ...u } : null;
    },

    async listBookingsByUser(userId) {
    return [...bookings.values()]
        .filter((b) => b.userId === userId)
        .map((b) => ({ ...b }));
    },
    async listAllBookings() {
        return [...bookings.values()].map((b) => ({ ...b }));
    },

    async addWaitlistEntry(entry) {
        waitlist.push({ ...entry });
        return { ...entry };
    },

    async getWaitlistEntry(id) {
        const found = waitlist.find((w) => w.id === id);
        return found ? { ...found } : null;
    },

    async listWaitlistByTier(tierId) {
        return waitlist.filter((w) => w.tierId === tierId).map((w) => ({ ...w }));
    },

    async listWaitlistByUser(userId) {
        return waitlist.filter((w) => w.userId === userId).map((w) => ({ ...w }));
    },

    async listAllWaitlist() {
        return waitlist.map((w) => ({ ...w }));
    },

    async updateWaitlistEntry(id, patch) {
        const idx = waitlist.findIndex((w) => w.id === id);
        if (idx === -1) return null;
        waitlist[idx] = { ...waitlist[idx], ...patch };
        return { ...waitlist[idx] };
    },
};
}
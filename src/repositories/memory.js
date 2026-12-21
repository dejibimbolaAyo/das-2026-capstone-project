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
  const waitlistOffers = new Map(); // offerId -> waitlist offer

  return {
    async insertUser(user) {
      if ([...users.values()].some((existing) => existing.email === user.email)) {
        throw new Error('UNIQUE constraint failed: users.email');
      }

      const savedUser = {
        ...user,
        isActive: user.isActive ?? true,
      };

      users.set(user.id, copy(savedUser));
      return copy(savedUser);
    },
    async findUserByEmail(email) {
      return copy([...users.values()].find((user) => user.email === email));
    },
    async findUserById(id) {
      return copy(users.get(id));
    },
    async listManagedUsers() {
      return [...users.values()]
        .filter((user) => ['organizer', 'staff'].includes(user.role))
        .sort((a, b) => a.email.localeCompare(b.email))
        .map(copy);
    },
    async setUserActive(id, isActive) {
      const user = users.get(id);

      if (!user || !['organizer', 'staff'].includes(user.role)) {
        return null;
      }

      const updatedUser = { ...user, isActive: Boolean(isActive) };
      users.set(id, copy(updatedUser));
      return copy(updatedUser);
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
    async checkInBooking(reference, eventId, checkedInAt) {
      const existing = bookings.get(reference);

      if (
        !existing ||
        existing.status !== 'paid' ||
        existing.eventId !== eventId
      ) {
        return null;
      }

      const updated = {
        ...existing,
        status: 'checked_in',
        checkedInAt,
      };

      bookings.set(reference, updated);

      return copy(updated);
    },
    async listBookingsForUser(userId) {
      // Newest first, the same order as sqlite.js.
      return [...bookings.values()].filter((booking) => booking.userId === userId).reverse().map(copy);
    },
    async listPendingBookingsBefore(cutoff) {
      const cutoffTime = new Date(cutoff).getTime();

      return [...bookings.values()]
        .filter(
          (booking) =>
            booking.status === 'pending' &&
            new Date(booking.createdAt).getTime() <= cutoffTime,
        )
        .map(copy);
    },
    async updateBooking(booking) {
      bookings.set(booking.reference, copy(booking));
      return copy(booking);
    },
    async transitionBookingAndReleaseSeats(booking, expectedStatus) {
      const existing = bookings.get(booking.reference);

      // Only proceed if the booking still has the expected status.
      if (!existing || existing.status !== expectedStatus) {
        return null;
      }

      const tier = tiers.get(booking.tierId);

      // Do not change the booking if its seats cannot be released.
      if (!tier || tier.sold < booking.quantity) {
        throw new Error('Could not release booking seats');
      }

      // These changes happen together without an intervening await.
      tier.sold -= booking.quantity;
      bookings.set(booking.reference, copy(booking));

      return copy(booking);
    },

    async expirePendingBookingAndReleaseSeats(booking) {
      const existing = bookings.get(booking.reference);

      // Only a pending booking can expire.
      if (!existing || existing.status !== 'pending') {
        return null;
      }

      const tier = tiers.get(booking.tierId);

      if (!tier || tier.sold < booking.quantity) {
        throw new Error('Could not release expired booking seats');
      }

      const updatedBooking = {
        ...existing,
        status: 'expired',
      };

      // Update the booking and release its seats together.
      tiers.set(booking.tierId, {
        ...tier,
        sold: tier.sold - booking.quantity,
      });

      bookings.set(booking.reference, copy(updatedBooking));

      return copy(updatedBooking);
    },

    // Build 8: waitlist entry methods.
    async insertWaitlistEntry(entry) {
      const duplicate = [...waitlistEntries.values()].some(
        (existing) =>
          existing.userId === entry.userId &&
          existing.tierId === entry.tierId &&
          ['waiting', 'offered'].includes(existing.status),
      );

      if (duplicate) {
        throw new Error('UNIQUE constraint failed: active waitlist user and tier');
      }

      const saved = {
        ...entry,
        status: entry.status || 'waiting',
      };

      waitlistEntries.set(saved.id, copy(saved));
      return copy(saved);
    },

    async findWaitlistEntry(id) {
      return copy(waitlistEntries.get(id));
    },

    async findActiveWaitlistEntry(userId, tierId) {
      const entry = [...waitlistEntries.values()].find(
        (item) =>
          item.userId === userId &&
          item.tierId === tierId &&
          ['waiting', 'offered'].includes(item.status),
      );

      return copy(entry);
    },

    async listWaitingEntriesForTier(tierId) {
      return [...waitlistEntries.values()]
        .filter(
          (entry) => entry.tierId === tierId && entry.status === 'waiting',
        )
        .map(copy);
    },

    async updateWaitlistEntry(entry) {
      waitlistEntries.set(entry.id, copy(entry));
      return copy(entry);
    },

    // Build 8: create an offer and hold its seats together.
    async createWaitlistOfferAndHoldSeats(entry, offer) {
      const existingEntry = waitlistEntries.get(entry.id);
      const tier = tiers.get(offer.tierId);

      // The entry must still be waiting.
      if (!existingEntry || existingEntry.status !== 'waiting') {
        return null;
      }

      // The tier must still have enough available seats.
      if (!tier || tier.sold + offer.quantity > tier.capacity) {
        return null;
      }

      // A tier can only have one active offer at a time.
      const activeOfferExists = [...waitlistOffers.values()].some(
        (existing) =>
          existing.tierId === offer.tierId && existing.status === 'offered',
      );

      if (activeOfferExists) {
        return null;
      }

      // Make all changes together, with no intervening await.
      tier.sold += offer.quantity;

      const updatedEntry = {
        ...existingEntry,
        status: 'offered',
        updatedAt: offer.createdAt,
      };

      const savedOffer = {
        ...offer,
        status: offer.status || 'offered',
      };

      waitlistEntries.set(entry.id, copy(updatedEntry));
      waitlistOffers.set(savedOffer.id, copy(savedOffer));

      return copy(savedOffer);
    },

    // Build 8: waitlist offer methods.
    async insertWaitlistOffer(offer) {
      const activeOfferExists = [...waitlistOffers.values()].some(
        (existing) =>
          existing.tierId === offer.tierId && existing.status === 'offered',
      );

      if (activeOfferExists) {
        throw new Error('UNIQUE constraint failed: active waitlist offer for tier');
      }

      const saved = {
        ...offer,
        status: offer.status || 'offered',
      };

      waitlistOffers.set(saved.id, copy(saved));
      return copy(saved);
    },

    async findWaitlistOffer(id) {
      return copy(waitlistOffers.get(id));
    },

    async findActiveWaitlistOfferForTier(tierId) {
      const offer = [...waitlistOffers.values()].find(
        (item) => item.tierId === tierId && item.status === 'offered',
      );

      return copy(offer);
    },
    async listExpiredWaitlistOffers(currentTime) {
      const currentTimestamp = new Date(currentTime).getTime();

      return [...waitlistOffers.values()]
        .filter(
          (offer) =>
            offer.status === 'offered' &&
            new Date(offer.expiresAt).getTime() <= currentTimestamp,
        )
        .map(copy);
    },

    async listWaitlistOffersForUser(userId) {
      const userEntryIds = new Set(
        [...waitlistEntries.values()]
          .filter((entry) => entry.userId === userId)
          .map((entry) => entry.id),
      );

      return [...waitlistOffers.values()]
        .filter((offer) => userEntryIds.has(offer.entryId))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map(copy);
    },

    async updateWaitlistOffer(offer) {
      waitlistOffers.set(offer.id, copy(offer));
      return copy(offer);
    },
    // Build 8: expire an offer and release its held seats exactly once.
    async expireWaitlistOfferAndReleaseSeats(offerId, currentTime) {
      const offer = waitlistOffers.get(offerId);

      if (
        !offer ||
        offer.status !== 'offered' ||
        new Date(offer.expiresAt).getTime() > new Date(currentTime).getTime()
      ) {
        return null;
      }

      const entry = waitlistEntries.get(offer.entryId);
      const tier = tiers.get(offer.tierId);

      if (!tier || tier.sold < offer.quantity) {
        throw new Error('Could not release expired waitlist offer seats');
      }

      // Update all records together without an intervening await.
      const expiredOffer = {
        ...offer,
        status: 'expired',
      };

      tier.sold -= offer.quantity;
      waitlistOffers.set(offerId, copy(expiredOffer));

      if (entry && entry.status === 'offered') {
        waitlistEntries.set(entry.id, copy({
          ...entry,
          status: 'expired',
          updatedAt: currentTime,
        }));
      }

      return copy(expiredOffer);
    },

    async acceptWaitlistOfferAndCreateBooking(
      offerId,
      userId,
      booking,
      currentTime,
    ) {
      const offer = waitlistOffers.get(offerId);

      if (
        !offer ||
        offer.status !== 'offered' ||
        new Date(offer.expiresAt).getTime() <=
        new Date(currentTime).getTime()
      ) {
        return null;
      }

      const entry = waitlistEntries.get(offer.entryId);

      if (
        !entry ||
        entry.userId !== userId ||
        entry.status !== 'offered'
      ) {
        return null;
      }

      if (bookings.has(booking.reference)) {
        throw new Error('Booking reference already exists');
      }

      const acceptedOffer = {
        ...offer,
        status: 'accepted',
      };

      const acceptedEntry = {
        ...entry,
        status: 'accepted',
        updatedAt: currentTime,
      };

      // Seats are already held by this offer.
      // Do not reserve them again.
      waitlistOffers.set(offerId, acceptedOffer);
      waitlistEntries.set(entry.id, acceptedEntry);
      bookings.set(booking.reference, copy(booking));

      return copy(booking);
    },

    close() { },
  };
}

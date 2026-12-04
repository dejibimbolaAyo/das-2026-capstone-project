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
  const waitlistEntries = new Map(); // entryId -> entry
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
    async listExpiredPendingBookings(cutoff) {
      return [...bookings.values()]
        .filter((booking) => booking.status === 'pending' && booking.createdAt <= cutoff)
        .map(copy);
    },
    async transitionBooking(booking, expectedStatus) {
      const existing = bookings.get(booking.reference);

      if (!existing || existing.status !== expectedStatus) {
        return false;
      }

      bookings.set(booking.reference, copy(booking));
      return copy(booking);
    },
    async transitionBookingAndReleaseSeats(booking, expectedStatus) {
      const existing = bookings.get(booking.reference);
      const tier = tiers.get(booking.tierId);

      if (!existing || existing.status !== expectedStatus) {
        return false;
      }

      if (!tier || tier.sold < booking.quantity) {
        throw new Error('Could not release booking seats');
      }

      // No await between checking and changing either record.
      tier.sold -= booking.quantity;
      bookings.set(booking.reference, copy(booking));

      return copy(booking);
    },

    async insertWaitlistEntry(entry) {
      const duplicate = [...waitlistEntries.values()].some(
        (existing) =>
          existing.tierId === entry.tierId &&
          existing.userId === entry.userId &&
          ['waiting', 'offered'].includes(existing.status),
      );

      if (duplicate) return false;

      waitlistEntries.set(entry.id, copy(entry));
      return copy(entry);
    },

    async findActiveWaitlistEntry(tierId, userId) {
      return copy(
        [...waitlistEntries.values()].find(
          (entry) =>
            entry.tierId === tierId &&
            entry.userId === userId &&
            ['waiting', 'offered'].includes(entry.status),
        ),
      );
    },

    async listWaitlistEntriesForTier(tierId) {
      return [...waitlistEntries.values()]
        .filter((entry) => entry.tierId === tierId)
        .sort((a, b) => {
          const timeDifference =
            new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();

          return timeDifference;
        })
        .map(copy);
    },

    async listWaitlistEntriesForUser(userId) {
      return [...waitlistEntries.values()]
        .filter((entry) => entry.userId === userId)
        .map(copy);
    },

    async findWaitlistOfferById(id) {
      return copy(waitlistOffers.get(id));
    },

    async findActiveWaitlistOfferForTier(tierId) {
      return copy(
        [...waitlistOffers.values()].find(
          (offer) => offer.tierId === tierId && offer.status === 'active',
        ),
      );
    },

    async listWaitlistOffersForUser(userId) {
      return [...waitlistOffers.values()]
        .filter((offer) => offer.userId === userId)
        .map(copy);
    },
    async listExpiredWaitlistOffers(now) {
      const cutoff = new Date(now).getTime();
      return [...waitlistOffers.values()]
        .filter((offer) => offer.status === 'active' && new Date(offer.expiresAt).getTime() <= cutoff)
        .map(copy);
    },

    // Reserve seats and offer them to the oldest waiting entry.
    // No await occurs between checking and changing the records.
    async offerNextWaitlistEntry(tierId, offer) {
      const activeOffer = [...waitlistOffers.values()].find(
        (item) => item.tierId === tierId && item.status === 'active',
      );

      if (activeOffer) return false;

      const entry = [...waitlistEntries.values()]
        .filter(
          (item) => item.tierId === tierId && item.status === 'waiting',
        )
        .sort(
          (a, b) =>
            new Date(a.createdAt).getTime() -
            new Date(b.createdAt).getTime(),
        )[0];

      if (!entry) return false;

      const tier = tiers.get(tierId);
      if (!tier || tier.capacity - tier.sold < entry.quantity) return false;

      tier.sold += entry.quantity;

      const offeredEntry = { ...entry, status: 'offered' };
      const createdOffer = {
        ...offer,
        entryId: entry.id,
        tierId,
        userId: entry.userId,
        quantity: entry.quantity,
        status: 'active',
      };

      waitlistEntries.set(entry.id, copy(offeredEntry));
      waitlistOffers.set(createdOffer.id, copy(createdOffer));

      return { entry: copy(offeredEntry), offer: copy(createdOffer) };
    },

    // Convert held offer seats into a pending booking.
    // Seats are already counted as sold, so do not reserve them again.
    async acceptWaitlistOffer(offerId, userId, booking, now) {
      const offer = waitlistOffers.get(offerId);

      if (!offer || offer.userId !== userId || offer.status !== 'active') {
        return false;
      }

      if (new Date(offer.expiresAt).getTime() <= now.getTime()) {
        const entry = waitlistEntries.get(offer.entryId);
        const tier = tiers.get(offer.tierId);

        if (!entry || entry.status !== 'offered') {
          throw new Error('Waitlist entry is not in offered state');
        }

        if (!tier || tier.sold < offer.quantity) {
          throw new Error('Could not release expired offer seats');
        }

        tier.sold -= offer.quantity;
        waitlistOffers.set(offerId, {
          ...offer,
          status: 'expired',
        });

        waitlistEntries.set(entry.id, {
          ...entry,
          status: 'expired',
        });

        return { expired: true, tierId: offer.tierId };
      }

      const entry = waitlistEntries.get(offer.entryId);
      if (!entry || entry.status !== 'offered') return false;

      waitlistOffers.set(offerId, {
        ...offer,
        status: 'accepted',
        acceptedAt: now.toISOString(),
      });

      waitlistEntries.set(entry.id, {
        ...entry,
        status: 'accepted',
      });

      bookings.set(booking.reference, copy(booking));
      return copy(booking);
    },

    // Release an expired offer's held seats exactly once.
    async expireWaitlistOffer(offerId, now) {
      const offer = waitlistOffers.get(offerId);

      if (
        !offer ||
        offer.status !== 'active' ||
        new Date(offer.expiresAt).getTime() > now.getTime()
      ) {
        return false;
      }

      const entry = waitlistEntries.get(offer.entryId);
      const tier = tiers.get(offer.tierId);

      if (!entry || entry.status !== 'offered') {
        throw new Error('Waitlist entry is not in offered state');
      }

      if (!tier || tier.sold < offer.quantity) {
        throw new Error('Could not release expired offer seats');
      }

      tier.sold -= offer.quantity;
      waitlistOffers.set(offerId, {
        ...offer,
        status: 'expired',
      });

      waitlistEntries.set(entry.id, {
        ...entry,
        status: 'expired',
      });

      return offer.tierId;
    },

    close() {},
  };
}

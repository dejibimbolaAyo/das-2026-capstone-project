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
  const refunds = new Map(); // bookingId -> refund
  const waitlistEntries = new Map(); // waitlist entry ID -> entry
  const waitlistOffers = new Map(); // offer ID -> offer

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
    async findActiveWaitlistEntry(userId, tierId) {
      const entry = [...waitlistEntries.values()].find(
        (existing) =>
          existing.userId === userId &&
          existing.tierId === tierId &&
          ['waiting', 'offered'].includes(existing.status),
      );
      return copy(entry);
    },
    async insertWaitlistEntry(entry) {
      waitlistEntries.set(entry.id, copy(entry));
      return copy(entry);
    },
    async listWaitingWaitlistEntries(tierId) {
      return [...waitlistEntries.values()]
        .filter((entry) => entry.tierId === tierId && entry.status === 'waiting')
        .map((entry, index) => ({ entry, index }))
        .sort((a, b) => (
          new Date(a.entry.createdAt) - new Date(b.entry.createdAt)
          || a.index - b.index
        ))
        .map(({ entry }) => copy(entry));
    },
    async findWaitlistEntryById(id) {
      return copy(waitlistEntries.get(id));
    },
    async updateWaitlistEntry(entry) {
      if (!waitlistEntries.has(entry.id)) return undefined;
      waitlistEntries.set(entry.id, copy(entry));
      return copy(entry);
    },
    async insertWaitlistOffer(offer) {
      if (waitlistOffers.has(offer.id)) {
        throw new Error('Waitlist offer already exists');
      }
      waitlistOffers.set(offer.id, copy(offer));
      return copy(offer);
    },
    async findWaitlistOfferById(id) {
      return copy(waitlistOffers.get(id));
    },
    async listActiveWaitlistOffers(tierId) {
      return [...waitlistOffers.values()]
        .filter((offer) => offer.tierId === tierId && offer.status === 'active')
        .map(copy);
    },
    async createWaitlistOffer({ offer, waitlistEntryId }) {
      const entry = waitlistEntries.get(waitlistEntryId);
      if (!entry || entry.status !== 'waiting') return undefined;

      const tier = tiers.get(entry.tierId);
      if (!tier || tier.sold + entry.quantity > tier.capacity) return undefined;

      tier.sold += entry.quantity;
      waitlistEntries.set(entry.id, copy({ ...entry, status: 'offered' }));
      waitlistOffers.set(offer.id, copy(offer));
      return copy(offer);
    },
    async acceptWaitlistOfferAndCreateBooking({ offerId, acceptedAt, booking }) {
      const offer = waitlistOffers.get(offerId);
      if (!offer || offer.status !== 'active') return undefined;

      if (new Date(offer.expiresAt).getTime() <= new Date(acceptedAt).getTime()) {
        return { expired: true };
      }

      const entry = waitlistEntries.get(offer.waitlistId);
      if (!entry || entry.status !== 'offered') return undefined;

      waitlistOffers.set(offerId, copy({
        ...offer,
        status: 'accepted',
        acceptedAt,
      }));
      waitlistEntries.set(entry.id, copy({ ...entry, status: 'fulfilled' }));
      bookings.set(booking.reference, copy(booking));
      return copy(booking);
    },
    async expireWaitlistOffer({ offerId, expiredAt, replacementEntry }) {
      const offer = waitlistOffers.get(offerId);
      if (!offer || offer.status !== 'active') return undefined;
      if (new Date(offer.expiresAt).getTime() > new Date(expiredAt).getTime()) {
        return undefined;
      }

      const entry = waitlistEntries.get(offer.waitlistId);
      if (!entry || entry.status !== 'offered') return undefined;

      const tier = tiers.get(offer.tierId);
      if (!tier || tier.sold < offer.quantity) return undefined;

      tier.sold -= offer.quantity;
      waitlistOffers.set(offerId, copy({ ...offer, status: 'expired' }));
      waitlistEntries.set(entry.id, copy({ ...entry, status: 'removed' }));

      if (replacementEntry) {
        waitlistEntries.set(replacementEntry.id, copy(replacementEntry));
      }

      return copy(replacementEntry);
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
        async checkInBooking({ reference, checkedInAt }) {
      const booking = bookings.get(reference);
      if (!booking || booking.status !== 'paid') return false;
      bookings.set(reference, copy({ ...booking, status: 'checked_in', checkedInAt }));
      return true;
    },
    async listBookingsForUser(userId) {
      // Newest first, the same order as sqlite.js.
      return [...bookings.values()].filter((booking) => booking.userId === userId).reverse().map(copy);
    },
    async updateBooking(booking) {
      bookings.set(booking.reference, copy(booking));
      return copy(booking);
    },

    async createRefund(refund) {
      const existing = refunds.get(refund.bookingId);

      if (existing) {
        if (existing.idempotencyKey !== refund.idempotencyKey) {
          throw new Error('A refund already exists for this booking');
        }

        return copy(existing);
      }

      const conflictingKey = [...refunds.values()].find(
        (existingRefund) => existingRefund.idempotencyKey === refund.idempotencyKey,
      );

      if (conflictingKey) {
        throw new Error('UNIQUE constraint failed: refunds.idempotency_key');
      }

      const booking = [...bookings.values()].find(
        (existingBooking) => existingBooking.id === refund.bookingId,
      );

      if (!booking) {
        throw new Error('Booking not found');
      }

      refunds.set(refund.bookingId, copy(refund));
      return copy(refund);
    },

    async findRefundByBookingId(bookingId) {
      return copy(refunds.get(bookingId));
    },

    async finalizeRefund({ bookingId, gatewayRef, completedAt }) {
      const refund = refunds.get(bookingId);
      const booking = [...bookings.values()].find(
        (existingBooking) => existingBooking.id === bookingId,
      );

      if (!refund || !booking) return undefined;

      if (refund.status === 'succeeded' && booking.status === 'refunded') {
        return { booking: copy(booking), refund: copy(refund) };
      }

      if (refund.status !== 'pending' || booking.status !== 'paid') {
        return undefined;
      }

      const tier = tiers.get(booking.tierId);

      if (!tier || tier.sold < booking.quantity) {
        throw new Error('Unable to release booking seats');
      }

      // No await occurs between these changes. The operation is atomic
      // within this in-memory repository.
      tier.sold -= booking.quantity;

      const updatedBooking = {
        ...booking,
        status: 'refunded',
      };

      const updatedRefund = {
        ...refund,
        status: 'succeeded',
        gatewayRef,
        completedAt,
      };

      bookings.set(booking.reference, copy(updatedBooking));
      refunds.set(bookingId, copy(updatedRefund));

      return {
        booking: copy(updatedBooking),
        refund: copy(updatedRefund),
      };
    },

    async listExpiredPendingBookings(asOf) {
      const asOfTime = new Date(asOf).getTime();

      if (!Number.isFinite(asOfTime)) {
        throw new TypeError('A valid expiry check date is required');
      }

      return [...bookings.values()]
        .filter((booking) => {
          if (booking.status !== 'pending' || !booking.holdUntil) return false;
          const holdUntilTime = new Date(booking.holdUntil).getTime();
          return Number.isFinite(holdUntilTime) && holdUntilTime <= asOfTime;
        })
        .sort((a, b) => new Date(a.holdUntil) - new Date(b.holdUntil))
        .map(copy);
    },

    async expirePendingBookingAndReleaseSeats({ bookingId, expiredAt }) {
      const expiredAtTime = new Date(expiredAt).getTime();

      if (!Number.isFinite(expiredAtTime)) {
        throw new TypeError('A valid expiry date is required');
      }

      const booking = [...bookings.values()].find(
        (existingBooking) => existingBooking.id === bookingId,
      );

      if (!booking || booking.status !== 'pending' || !booking.holdUntil) {
        return undefined;
      }

      const holdUntilTime = new Date(booking.holdUntil).getTime();

      if (!Number.isFinite(holdUntilTime) || holdUntilTime > expiredAtTime) {
        return undefined;
      }

      const tier = tiers.get(booking.tierId);

      if (!tier || tier.sold < booking.quantity) {
        throw new Error('Unable to release booking seats');
      }

      // Check eligibility and seat availability before changing either record.
      tier.sold -= booking.quantity;

      const updatedBooking = {
        ...booking,
        status: 'cancelled',
        cancelledAt: expiredAt,
      };

      bookings.set(booking.reference, copy(updatedBooking));
      return copy(updatedBooking);
    },
    async cancelBookingAndReleaseSeats({ bookingId, expectedStatus, cancelledAt }) {
      const booking = [...bookings.values()].find(
        (existingBooking) => existingBooking.id === bookingId,
      );

      if (!booking || booking.status !== expectedStatus) return undefined;

      if (!['pending', 'paid'].includes(expectedStatus)) {
        return undefined;
      }

      const tier = tiers.get(booking.tierId);

      if (!tier || tier.sold < booking.quantity) {
        throw new Error('Unable to release booking seats');
      }

      // Check everything before changing either record.
      tier.sold -= booking.quantity;

      const updatedBooking = {
        ...booking,
        status: 'cancelled',
        cancelledAt,
      };

      bookings.set(booking.reference, copy(updatedBooking));
      return copy(updatedBooking);
    },

    close() {},
  };
}


// Event rules for the API: create, add tiers, publish, unpublish, search.
// The repository is passed in, so tests (and Build 5) can give it a different one.

import { DomainError } from '../domain/errors.js';
import { searchEvents, summarizeEvent } from '../domain/eventSearch.js';
import { newId } from '../domain/ids.js';
import {
  MAX_LENGTHS,
  hasStarted,
  optionalText,
  requireFutureDate,
  requireText,
  requireWholeNumber,
} from '../domain/validation.js';

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export function requireActor(actorId) {
  if (typeof actorId !== 'string' || actorId.trim() === '') {
    throw new DomainError('UNAUTHENTICATED', 'Log in first');
  }
  return actorId.trim();
}

function requireObject(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new DomainError('VALIDATION', 'Request body must be a JSON object');
  }
  return input;
}

export function createEventService({ repository, seatService, now = () => new Date() }) {
  async function getEvent(eventId) {
    const event = await repository.findEvent(eventId);
    if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
    return event;
  }

  async function getOwnEvent(actorId, eventId) {
    const event = await getEvent(eventId);
    if (event.organizerId !== actorId) {
      throw new DomainError('FORBIDDEN', 'Only the organizer of this event can change it');
    }
    return event;
  }

  async function withTiers(event) {
    const tiers = await repository.listTiersForEvent(event.id);
    return {
      ...summarizeEvent(event, tiers),
      organizerId: event.organizerId,
      tiers: tiers.map((tier) => ({ ...tier, seatsLeft: tier.capacity - tier.sold })),
    };
  }

  return {
    async createEvent(actorId, input) {
      const organizerId = requireActor(actorId);
      const { title, city, venue, startsAt } = requireObject(input);
      const event = {
        id: newId(),
        organizerId,
        title: requireText(title, 'title', MAX_LENGTHS.title),
        city: requireText(city, 'city', MAX_LENGTHS.city),
        venue: optionalText(venue, 'venue', MAX_LENGTHS.venue),
        startsAt: requireFutureDate(startsAt, 'startsAt', now()),
        status: 'draft',
      };
      return withTiers(await repository.insertEvent(event));
    },

    async addTier(actorId, eventId, input) {
      const organizerId = requireActor(actorId);
      const { name, priceCents, capacity } = requireObject(input);
      await getOwnEvent(organizerId, eventId);
      const tier = {
        id: newId(),
        eventId,
        name: requireText(name, 'name', MAX_LENGTHS.name),
        // Money is ALWAYS whole cents.
        priceCents: requireWholeNumber(priceCents, 'priceCents', 0),
        capacity: requireWholeNumber(capacity, 'capacity', 1),
        sold: 0,
      };
      const saved = await repository.insertTier(tier);
      return { ...saved, seatsLeft: saved.capacity - saved.sold };
    },

    // Edit an event the caller owns. Only the fields sent change. Status is NOT
    // editable here: publish and unpublish are their own actions.
    async updateEvent(actorId, eventId, input) {
      const organizerId = requireActor(actorId);
      const changes = requireObject(input);
      const event = await getOwnEvent(organizerId, eventId);
      const next = { ...event };
      if (changes.title !== undefined) next.title = requireText(changes.title, 'title', MAX_LENGTHS.title);
      if (changes.city !== undefined) next.city = requireText(changes.city, 'city', MAX_LENGTHS.city);
      if (changes.venue !== undefined) next.venue = optionalText(changes.venue, 'venue', MAX_LENGTHS.venue);
      if (changes.startsAt !== undefined) {
        // Only a CHANGED date has to be in the future, so an organizer can still
        // fix the title of an event that has already happened.
        const sameInstant = new Date(changes.startsAt).getTime() === new Date(event.startsAt).getTime();
        next.startsAt = sameInstant ? event.startsAt : requireFutureDate(changes.startsAt, 'startsAt', now());
      }
      return withTiers(await repository.updateEvent(next));
    },

    // Edit a tier's name, price or capacity. Price changes apply to NEW bookings
    // only (a booking stores its own amount). Capacity can never go below what is
    // already sold; raising it hands the new seats to the waitlist first.
    async updateTier(actorId, eventId, tierId, input) {
      const organizerId = requireActor(actorId);
      const changes = requireObject(input);
      await getOwnEvent(organizerId, eventId);
      const tier = await repository.findTier(tierId);
      if (!tier || tier.eventId !== eventId) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      const next = {
        name: changes.name === undefined ? tier.name : requireText(changes.name, 'name', MAX_LENGTHS.name),
        priceCents: changes.priceCents === undefined ? tier.priceCents : requireWholeNumber(changes.priceCents, 'priceCents', 0),
        capacity: changes.capacity === undefined ? tier.capacity : requireWholeNumber(changes.capacity, 'capacity', 1),
      };
      if (!(await repository.updateTierDetails(tierId, next))) {
        throw new DomainError('TIER_BELOW_SOLD', `Capacity cannot be lower than the ${tier.sold} tickets already sold or held`);
      }
      if (next.capacity > tier.capacity && seatService) await seatService.offerToWaitlist(tierId);
      const saved = await repository.findTier(tierId);
      return { ...saved, seatsLeft: saved.capacity - saved.sold };
    },

    // Bookings for one of the caller's own events, newest first, one page at a time.
    // Attendees are shown by name only. Another organizer's event is FORBIDDEN.
    async listEventBookings(actorId, eventId, { limit, offset } = {}) {
      const organizerId = requireActor(actorId);
      await getOwnEvent(organizerId, eventId);
      const pageSize = limit === undefined ? DEFAULT_PAGE_SIZE : Math.min(requireWholeNumber(limit, 'limit', 1), MAX_PAGE_SIZE);
      const start = offset === undefined ? 0 : requireWholeNumber(offset, 'offset', 0);
      const all = await repository.listBookingsForEvent(eventId);
      const tierNames = new Map((await repository.listTiersForEvent(eventId)).map((tier) => [tier.id, tier.name]));
      const names = new Map();
      const bookings = [];
      for (const booking of all.slice(start, start + pageSize)) {
        if (!names.has(booking.userId)) names.set(booking.userId, (await repository.findUserById(booking.userId))?.name ?? '');
        const { id, userId, chargeId, ...visible } = booking;
        bookings.push({ ...visible, attendeeName: names.get(userId), tierName: tierNames.get(booking.tierId) ?? '' });
      }
      const live = all.filter((booking) => booking.status === 'paid' || booking.status === 'checked_in');
      return {
        bookings,
        total: all.length,
        limit: pageSize,
        offset: start,
        // Money in whole cents, only from bookings that are paid or checked in.
        summary: {
          ticketsSold: live.reduce((sum, booking) => sum + booking.quantity, 0),
          revenueCents: live.reduce((sum, booking) => sum + booking.amountCents, 0),
          checkedIn: all.filter((booking) => booking.status === 'checked_in').reduce((sum, booking) => sum + booking.quantity, 0),
        },
      };
    },

    async publishEvent(actorId, eventId) {
      const event = await getOwnEvent(requireActor(actorId), eventId);
      const tiers = await repository.listTiersForEvent(eventId);
      if (tiers.length === 0) {
        throw new DomainError('INVALID_STATE', 'Add at least one ticket tier before publishing');
      }
      return withTiers(await repository.updateEvent({ ...event, status: 'published' }));
    },

    async unpublishEvent(actorId, eventId) {
      const event = await getOwnEvent(requireActor(actorId), eventId);
      return withTiers(await repository.updateEvent({ ...event, status: 'draft' }));
    },

    // Drafts are only visible to their organizer. To anyone else they do not exist.
    async getEvent(actorId, eventId) {
      const event = await getEvent(eventId);
      if (event.status !== 'published' && event.organizerId !== actorId) {
        throw new DomainError('NOT_FOUND', 'Event not found');
      }
      return withTiers(event);
    },

    // The organizer's own events, drafts included, for their dashboard.
    async listOwnEvents(actorId) {
      const events = await repository.listEventsByOrganizer(requireActor(actorId));
      return Promise.all(events.map(withTiers));
    },

    async searchPublishedEvents(criteria = {}, sortBy = 'date') {
      // Public search: published events that have not started yet.
      const current = now();
      const published = (await repository.listEvents()).filter(
        (event) => event.status === 'published' && !hasStarted(event, current),
      );
      const summaries = await Promise.all(
        published.map(async (event) => summarizeEvent(event, await repository.listTiersForEvent(event.id))),
      );
      return searchEvents(summaries, criteria, sortBy);
    },

    // One page of the search. The caller says how many (limit) and where to start
    // (offset). total is the number of matches before paging, so a screen can say
    // "Showing 20 of 1,342" and know when to stop asking for more.
    async searchPublishedEventsPage(criteria = {}, sortBy = 'date', { limit, offset } = {}) {
      const pageSize = limit === undefined ? DEFAULT_PAGE_SIZE : Math.min(requireWholeNumber(limit, 'limit', 1), MAX_PAGE_SIZE);
      const start = offset === undefined ? 0 : requireWholeNumber(offset, 'offset', 0);
      const all = await this.searchPublishedEvents(criteria, sortBy);
      return { events: all.slice(start, start + pageSize), total: all.length, limit: pageSize, offset: start };
    },
  };
}

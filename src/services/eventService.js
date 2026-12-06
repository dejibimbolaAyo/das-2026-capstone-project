// Build 4: the event use cases. All business rules live here or in src/domain.
// A service knows nothing about HTTP: no request, no response, no status codes.

import { newId } from '../domain/ids.js';
import { DomainError } from '../domain/errors.js';
import { requireText, requireWholeNumber, requireIsoDate } from '../domain/validation.js';
import { searchEvents } from '../domain/eventSearch.js';

const isBlank = (value) => value === undefined || value === null || String(value).trim() === '';

export function createEventService({ repo }) {
  async function loadEvent(eventId) {
    const event = await repo.getEvent(eventId);
    if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
    return event;
  }

  function requireOrganizer(event, userId) {
    if (event.organizerId !== userId) {
      throw new DomainError('FORBIDDEN', 'Only the organizer of this event can do that');
    }
  }

  const withSeatsLeft = (tier) => ({ ...tier, seatsLeft: tier.capacity - tier.sold });

  async function createEvent(userId, input) {
    let venue = '';
    if (input.venue !== undefined) {
      if (typeof input.venue !== 'string') throw new DomainError('VALIDATION', 'venue must be text');
      venue = input.venue.trim();
    }
    const event = {
      id: newId(),
      organizerId: userId,
      title: requireText(input.title, 'Title'),
      city: requireText(input.city, 'City'),
      venue,
      startsAt: requireIsoDate(input.startsAt, 'startsAt'),
      status: 'draft',
    };
    return repo.insertEvent(event);
  }

  async function addTier(userId, eventId, input) {
    const event = await loadEvent(eventId);
    requireOrganizer(event, userId);
    const tier = {
      id: newId(),
      eventId,
      name: requireText(input.name, 'Tier name'),
      // Money is ALWAYS whole cents.
      priceCents: requireWholeNumber(input.priceCents, 'priceCents', 0),
      capacity: requireWholeNumber(input.capacity, 'capacity', 1),
      sold: 0,
    };
    return withSeatsLeft(await repo.insertTier(tier));
  }

  async function publishEvent(userId, eventId) {
    const event = await loadEvent(eventId);
    requireOrganizer(event, userId);
    if (event.status === 'published') {
      throw new DomainError('INVALID_STATE', 'Event is already published');
    }
    if ((await repo.listTiersByEvent(eventId)).length === 0) {
      throw new DomainError('INVALID_STATE', 'Add at least one ticket tier before publishing');
    }
    return repo.updateEvent(eventId, { status: 'published' });
  }

  async function unpublishEvent(userId, eventId) {
    const event = await loadEvent(eventId);
    requireOrganizer(event, userId);
    if (event.status !== 'published') {
      throw new DomainError('INVALID_STATE', 'Only a published event can be unpublished');
    }
    return repo.updateEvent(eventId, { status: 'draft' });
  }

  // userId is optional: a published event is public, a draft is only for its organizer.
  async function getEvent(eventId, userId) {
    const event = await repo.getEvent(eventId);
    if (!event || (event.status !== 'published' && event.organizerId !== userId)) {
      throw new DomainError('NOT_FOUND', 'Event not found');
    }
    const tiers = (await repo.listTiersByEvent(eventId)).map(withSeatsLeft);
    return { ...event, tiers };
  }

  // query holds plain strings from the URL. The search and sort rules are the ones
  // we already wrote in src/domain/eventSearch.js.
  async function listEvents(query = {}) {
    let onlyAvailable = false;
    if (!isBlank(query.onlyAvailable)) {
      if (!['true', 'false'].includes(query.onlyAvailable)) {
        throw new DomainError('VALIDATION', 'onlyAvailable must be true or false');
      }
      onlyAvailable = query.onlyAvailable === 'true';
    }
    const criteria = {
      q: query.q,
      city: query.city,
      from: query.from,
      to: query.to,
      maxPriceCents: isBlank(query.maxPriceCents) ? undefined : Number(query.maxPriceCents),
      onlyAvailable,
    };

    const summaries = [];
    for (const event of await repo.listEvents()) {
      if (event.status !== 'published') continue;
      const tiers = await repo.listTiersByEvent(event.id);
      summaries.push({
        id: event.id,
        title: event.title,
        city: event.city,
        venue: event.venue,
        startsAt: event.startsAt,
        status: event.status,
        cheapestPriceCents: tiers.length ? Math.min(...tiers.map((t) => t.priceCents)) : null,
        seatsLeft: tiers.reduce((total, t) => total + (t.capacity - t.sold), 0),
      });
    }
    return searchEvents(summaries, criteria, isBlank(query.sort) ? 'date' : query.sort);
  }

  return { createEvent, addTier, publishEvent, unpublishEvent, getEvent, listEvents };
}
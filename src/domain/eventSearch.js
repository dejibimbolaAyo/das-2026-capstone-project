// Build 2: search, filter and sort. Pure functions: events in, NEW list out.
// Nothing here changes the list it is given, and nothing here touches the store.

import { DomainError } from './errors.js';
import { mergeSort } from './sorting.js';

const SORT_OPTIONS = ['date', 'price', 'availability'];
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

const isBlank = (value) => value === undefined || value === null || value === '';

// Dates are ISO strings. Returns milliseconds, or throws VALIDATION.
function parseDate(value, field, { endOfDay = false } = {}) {
  if (typeof value !== 'string') {
    throw new DomainError('VALIDATION', `${field} must be an ISO date string`);
  }
  const dateOnly = DATE_ONLY.test(value);
  const time = Date.parse(dateOnly ? `${value}T00:00:00.000Z` : value);
  // A "real" date survives a round trip: 2026-02-31 does not.
  const real = !Number.isNaN(time) && (!dateOnly || new Date(time).toISOString().startsWith(value));
  if (!real) throw new DomainError('VALIDATION', `${field} is not a real date`);
  // A date-only upper bound means "up to the end of that whole day".
  return dateOnly && endOfDay ? time + 24 * 60 * 60 * 1000 - 1 : time;
}

export function filterEvents(summaries, criteria = {}) {
  const { q, city, from, to, maxPriceCents, onlyAvailable } = criteria;

  // Check every input first, so a bad one fails even when the list is empty.
  const fromTime = isBlank(from) ? undefined : parseDate(from, 'from');
  const toTime = isBlank(to) ? undefined : parseDate(to, 'to', { endOfDay: true });
  if (!isBlank(maxPriceCents) && (!Number.isInteger(maxPriceCents) || maxPriceCents < 0)) {
    throw new DomainError('VALIDATION', 'maxPriceCents must be a whole number of at least 0');
  }
  const text = isBlank(q) ? '' : String(q).trim().toLowerCase();
  const wantedCity = isBlank(city) ? '' : String(city).trim().toLowerCase();

  return summaries.filter((event) => {
    if (text && !`${event.title}\n${event.venue}`.toLowerCase().includes(text)) return false;
    if (wantedCity && event.city.toLowerCase() !== wantedCity) return false;
    const startsAt = Date.parse(event.startsAt);
    if (fromTime !== undefined && startsAt < fromTime) return false;
    if (toTime !== undefined && startsAt > toTime) return false;
    if (!isBlank(maxPriceCents)) {
      // No tiers means no price, so the event is left out of any price filter.
      if (event.cheapestPriceCents === null || event.cheapestPriceCents > maxPriceCents) return false;
    }
    if (onlyAvailable && event.seatsLeft <= 0) return false;
    return true;
  });
}

function byTitleThenId(a, b) {
  return a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
}

const COMPARATORS = {
  date: (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt) || byTitleThenId(a, b),
  price: (a, b) => {
    // Cheapest first; an event with no price goes last.
    const aNone = a.cheapestPriceCents === null;
    const bNone = b.cheapestPriceCents === null;
    if (aNone !== bNone) return aNone ? 1 : -1;
    const diff = aNone ? 0 : a.cheapestPriceCents - b.cheapestPriceCents;
    return diff || byTitleThenId(a, b);
  },
  availability: (a, b) => b.seatsLeft - a.seatsLeft || byTitleThenId(a, b),
};

export function sortEvents(summaries, sortBy = 'date') {
  if (!SORT_OPTIONS.includes(sortBy)) {
    throw new DomainError('VALIDATION', `sortBy must be one of: ${SORT_OPTIONS.join(', ')}`);
  }
  return mergeSort(summaries, COMPARATORS[sortBy]);
}

export function searchEvents(summaries, criteria = {}, sortBy = 'date') {
  if (!SORT_OPTIONS.includes(sortBy)) {
    throw new DomainError('VALIDATION', `sortBy must be one of: ${SORT_OPTIONS.join(', ')}`);
  }
  return sortEvents(filterEvents(summaries, criteria), sortBy);
}
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeEvent, filterEvents, sortEvents, searchEvents } from '../src/domain/eventSearch.js';
import { mergeSort } from '../src/domain/sorting.js';
import { DomainError } from '../src/domain/errors.js';

const ev = (id, title, city, startsAt, tiers = []) =>
  summarizeEvent({ id, title, city, venue: '', startsAt, status: 'published' }, tiers);
const tier = (priceCents, capacity = 10, sold = 0) => ({ priceCents, capacity, sold });
const titles = (list) => list.map((e) => e.title);

const isValidation = (err) => err instanceof DomainError && err.code === 'VALIDATION';

const meetup = ev('e1', 'Lagos Tech Meetup', 'Lagos', '2026-12-03T10:00:00Z', [tier(2000)]);
const jazz = ev('e2', 'Abuja Jazz Night', 'Abuja', '2026-12-05T17:00:00Z', [tier(5000)]);
const mystery = ev('e3', 'Mystery Show', 'Lagos', '2026-12-04T10:00:00Z', []); // no tiers
const all = [meetup, jazz, mystery];

describe('S05 gaps: search and filter', () => {
  it('finds "Abuja Jazz Night" when searching JAZZ in capitals', () => {
    assert.deepEqual(titles(filterEvents(all, { q: 'JAZZ' })), ['Abuja Jazz Night']);
  });

  it('includes a 5 PM event when "to" is its date, and excludes it the day before', () => {
    assert.ok(titles(filterEvents(all, { to: '2026-12-05' })).includes('Abuja Jazz Night'));
    assert.ok(!titles(filterEvents(all, { to: '2026-12-04' })).includes('Abuja Jazz Night'));
  });

  it('leaves out events with no tiers when filtering by price', () => {
    assert.ok(!titles(filterEvents(all, { maxPriceCents: 1000000 })).includes('Mystery Show'));
  });

  it('max price plus price sort returns only cheap enough events, cheapest first', () => {
    const result = searchEvents(all, { maxPriceCents: 5000 }, 'price');
    assert.deepEqual(titles(result), ['Lagos Tech Meetup', 'Abuja Jazz Night']);
  });
});

describe('S05 gaps: sorting', () => {
  it('puts events with no price last when sorting by price', () => {
    assert.equal(sortEvents(all, 'price').at(-1).title, 'Mystery Show');
  });

  it('keeps same-time events in title order, then id order', () => {
    const t = '2026-12-10T10:00:00Z';
    const list = [ev('b', 'Beta', 'Lagos', t), ev('a', 'Alpha', 'Lagos', t)];
    assert.deepEqual(titles(sortEvents(list, 'date')), ['Alpha', 'Beta']);

    const sameTitle = [ev('2', 'Same', 'Lagos', t), ev('1', 'Same', 'Lagos', t)];
    assert.deepEqual(sortEvents(sameTitle, 'date').map((e) => e.id), ['1', '2']);
  });
});

describe('S05 gaps: original list is unchanged', () => {
  it('filterEvents returns a new list and leaves the original alone', () => {
    const snapshot = JSON.stringify(all);
    const result = filterEvents(all, { city: 'lagos' });
    assert.notEqual(result, all);
    assert.equal(JSON.stringify(all), snapshot);
  });

  it('searchEvents leaves the original list alone', () => {
    const snapshot = JSON.stringify(all);
    searchEvents(all, { q: 'a', maxPriceCents: 9999 }, 'availability');
    assert.equal(JSON.stringify(all), snapshot);
  });
});

describe('empty lists', () => {
  it('filter, sort and search all return an empty list', () => {
    assert.deepEqual(filterEvents([], { city: 'Lagos' }), []);
    assert.deepEqual(sortEvents([], 'price'), []);
    assert.deepEqual(searchEvents([], { q: 'x' }, 'date'), []);
  });
});

describe('VALIDATION error codes', () => {
  it('rejects a bad from date', () => {
    assert.throws(() => filterEvents(all, { from: 'yesterday' }), isValidation);
  });
  it('rejects a bad to date', () => {
    assert.throws(() => filterEvents(all, { to: 'not-a-date' }), isValidation);
  });
  it('rejects a price that is not a whole number', () => {
    assert.throws(() => filterEvents(all, { maxPriceCents: 12.5 }), isValidation);
    assert.throws(() => filterEvents(all, { maxPriceCents: 'abc' }), isValidation);
  });
  it('rejects an unknown sort option', () => {
    assert.throws(() => sortEvents(all, 'random'), isValidation);
    assert.throws(() => searchEvents(all, {}, 'random'), isValidation);
  });
});

describe('mergeSort extras', () => {
  it('never calls Array.prototype.sort', () => {
    const original = Array.prototype.sort;
    Array.prototype.sort = () => {
      throw new Error('Array.prototype.sort was called');
    };
    let result;
    try {
      result = mergeSort([3, 1, 2]);
    } finally {
      Array.prototype.sort = original;
    }
    assert.deepEqual(result, [1, 2, 3]);
  });

  it('returns a new array, even when the input is already sorted', () => {
    const input = [1, 2, 3];
    assert.notEqual(mergeSort(input), input);
    const one = [7];
    assert.notEqual(mergeSort(one), one);
  });

  it('sorts descending when given a descending comparator', () => {
    assert.deepEqual(mergeSort([2, 9, 4], (a, b) => b - a), [9, 4, 2]);
  });
});
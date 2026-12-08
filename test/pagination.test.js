// Lists that grow without limit come back one page at a time:
// GET /api/my/events, GET /api/bookings and GET /api/waitlist.
// Each answers { <items>, total, limit, offset }, newest first, and only ever
// counts the caller's own records.

import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createTicketingServer } from '../src/server.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';

const SECRET = 'test-secret-test-secret';

for (const [name, makeRepository] of Object.entries({ memory: createMemoryRepository, sqlite: createSqliteRepository })) {
  describe(`paging the lists that grow (${name} repository)`, () => {
    let server;
    let baseUrl;

    beforeEach(async () => {
      if (server) await new Promise((resolve) => server.close(resolve));
      server = createTicketingServer({ repository: makeRepository(), authSecret: SECRET });
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
      });
      baseUrl = `http://127.0.0.1:${server.address().port}`;
    });

    after(async () => {
      if (server) await new Promise((resolve) => server.close(resolve));
    });

    async function call(method, path, { token, body } = {}) {
      const headers = {};
      if (token) headers.authorization = `Bearer ${token}`;
      if (body !== undefined) headers['content-type'] = 'application/json';
      const response = await fetch(`${baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: response.status, body: await response.json() };
    }
    async function signUp(name, role) {
      const result = await call('POST', '/api/auth/signup', { body: { name, email: `${name}@example.com`, password: 'password-123', role } });
      assert.equal(result.status, 201);
      return result.body.token;
    }
    const assertError = (result, status, code) => {
      assert.equal(result.status, status);
      assert.equal(result.body.error.code, code);
    };

    async function newEvent(organizer, title, capacities = [50]) {
      const event = (await call('POST', '/api/events', { token: organizer, body: { title, city: 'Lagos', startsAt: '2027-06-01T17:00:00Z' } })).body;
      const tiers = [];
      for (const [index, capacity] of capacities.entries()) {
        tiers.push((await call('POST', `/api/events/${event.id}/tiers`, { token: organizer, body: { name: `Tier ${index + 1}`, priceCents: 1000, capacity } })).body);
      }
      await call('POST', `/api/events/${event.id}/publish`, { token: organizer });
      return { event, tiers };
    }

    describe('GET /api/my/events', () => {
      it('gives one default page of 20, newest first, with the total', async () => {
        const organizer = await signUp('organizer', 'organizer');
        for (let i = 1; i <= 25; i += 1) {
          await call('POST', '/api/events', { token: organizer, body: { title: `Event ${i}`, city: 'Lagos', startsAt: '2027-06-01T17:00:00Z' } });
        }
        const page = (await call('GET', '/api/my/events', { token: organizer })).body;
        assert.equal(page.events.length, 20);
        assert.equal(page.total, 25);
        assert.equal(page.limit, 20);
        assert.equal(page.offset, 0);
        assert.equal(page.events[0].title, 'Event 25');
        assert.equal(page.events[19].title, 'Event 6');
      });

      it('gives the rest on the next page, and nothing past the end', async () => {
        const organizer = await signUp('organizer', 'organizer');
        for (let i = 1; i <= 25; i += 1) {
          await call('POST', '/api/events', { token: organizer, body: { title: `Event ${i}`, city: 'Lagos', startsAt: '2027-06-01T17:00:00Z' } });
        }
        const rest = (await call('GET', '/api/my/events?limit=10&offset=20', { token: organizer })).body;
        assert.deepEqual(rest.events.map((event) => event.title), ['Event 5', 'Event 4', 'Event 3', 'Event 2', 'Event 1']);
        assert.equal(rest.total, 25);
        assert.deepEqual((await call('GET', '/api/my/events?offset=100', { token: organizer })).body.events, []);
      });

      it('counts only the caller\'s own events', async () => {
        const one = await signUp('one', 'organizer');
        const two = await signUp('two', 'organizer');
        await newEvent(one, 'Mine');
        await newEvent(two, 'Theirs');
        const page = (await call('GET', '/api/my/events', { token: one })).body;
        assert.equal(page.total, 1);
        assert.equal(page.events[0].title, 'Mine');
      });

      it('lowers a limit above 100 to 100, and rejects bad values', async () => {
        const organizer = await signUp('organizer', 'organizer');
        assert.equal((await call('GET', '/api/my/events?limit=5000', { token: organizer })).body.limit, 100);
        for (const query of ['limit=0', 'limit=-1', 'limit=abc', 'limit=1.5', 'offset=-1', 'offset=abc']) {
          assertError(await call('GET', `/api/my/events?${query}`, { token: organizer }), 400, 'VALIDATION');
        }
      });
    });

    describe('GET /api/bookings', () => {
      it('pages the caller\'s bookings, newest first, and counts only their own', async () => {
        const organizer = await signUp('organizer', 'organizer');
        const ada = await signUp('ada', 'attendee');
        const bayo = await signUp('bayo', 'attendee');
        const { tiers } = await newEvent(organizer, 'Concert');
        for (const quantity of [1, 2, 3]) await call('POST', '/api/bookings', { token: ada, body: { tierId: tiers[0].id, quantity } });
        await call('POST', '/api/bookings', { token: bayo, body: { tierId: tiers[0].id, quantity: 1 } });

        const first = (await call('GET', '/api/bookings?limit=2', { token: ada })).body;
        assert.deepEqual(first.bookings.map((booking) => booking.quantity), [3, 2]);
        assert.equal(first.total, 3);
        assert.equal(first.limit, 2);
        assert.equal(first.offset, 0);
        assert.equal(first.bookings[0].event.title, 'Concert');

        const second = (await call('GET', '/api/bookings?limit=2&offset=2', { token: ada })).body;
        assert.deepEqual(second.bookings.map((booking) => booking.quantity), [1]);
        assert.equal(second.total, 3);
      });

      it('has the default page size and rejects bad values', async () => {
        const ada = await signUp('ada', 'attendee');
        const empty = (await call('GET', '/api/bookings', { token: ada })).body;
        assert.deepEqual(empty, { bookings: [], total: 0, limit: 20, offset: 0 });
        assertError(await call('GET', '/api/bookings?limit=0', { token: ada }), 400, 'VALIDATION');
        assertError(await call('GET', '/api/bookings?offset=-3', { token: ada }), 400, 'VALIDATION');
      });
    });

    describe('GET /api/waitlist', () => {
      it('pages the caller\'s entries, newest first, and counts only their own', async () => {
        const organizer = await signUp('organizer', 'organizer');
        const ada = await signUp('ada', 'attendee');
        const bayo = await signUp('bayo', 'attendee');
        const { tiers } = await newEvent(organizer, 'Sold out', [1, 1, 1]);
        for (const tier of tiers) await call('POST', '/api/bookings', { token: ada, body: { tierId: tier.id, quantity: 1 } });
        for (const tier of tiers) await call('POST', '/api/waitlist', { token: bayo, body: { tierId: tier.id, quantity: 1 } });

        const first = (await call('GET', '/api/waitlist?limit=2', { token: bayo })).body;
        assert.deepEqual(first.entries.map((entry) => entry.tierName), ['Tier 3', 'Tier 2']);
        assert.equal(first.total, 3);
        assert.equal(first.limit, 2);

        const second = (await call('GET', '/api/waitlist?limit=2&offset=2', { token: bayo })).body;
        assert.deepEqual(second.entries.map((entry) => entry.tierName), ['Tier 1']);

        assert.deepEqual((await call('GET', '/api/waitlist', { token: ada })).body, { entries: [], total: 0, limit: 20, offset: 0 });
      });

      it('rejects bad values', async () => {
        const ada = await signUp('ada', 'attendee');
        assertError(await call('GET', '/api/waitlist?limit=0', { token: ada }), 400, 'VALIDATION');
        assertError(await call('GET', '/api/waitlist?offset=x', { token: ada }), 400, 'VALIDATION');
      });
    });
  });
}

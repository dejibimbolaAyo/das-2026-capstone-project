import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  listEvents,
  getEvent,
  signup,
  login,
  getMe,
  createBooking,
  getMyBookings,
  getBooking,
  pay,
  cancelBooking,
  getMyEvents,
  createEvent,
  addTier,
  publishEvent,
  unpublishEvent,
} from '../public/js/api.js';

const originalFetch = globalThis.fetch;
const originalLocalStorage = globalThis.localStorage;

let requests;

function response(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return data;
    },
  };
}

function setToken(token = 'test-jwt-token') {
  const values = new Map([['ticketing_token', token]]);

  globalThis.localStorage = {
    getItem(key) {
      return values.get(key) ?? null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
    removeItem(key) {
      values.delete(key);
    },
  };
}

function mockFetch(data = { success: true }, status = 200) {
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    return response(data, status);
  };
}

function lastRequest() {
  return requests[requests.length - 1];
}

beforeEach(() => {
  requests = [];
  setToken();
  mockFetch();
});

afterEach(() => {
  globalThis.fetch = originalFetch;

  if (originalLocalStorage === undefined) {
    delete globalThis.localStorage;
  } else {
    globalThis.localStorage = originalLocalStorage;
  }
});

describe('Build 7 frontend API', () => {
  describe('Public event browsing', () => {
    it('lists events without requiring authentication', async () => {
      const data = { events: [{ id: 'event-1', title: 'Tech Summit' }] };
      mockFetch(data);

      const result = await listEvents();

      assert.deepEqual(result, data);
      assert.equal(lastRequest().url, '/api/events?sort=date');
      assert.equal(lastRequest().options.method, 'GET');
      assert.equal(lastRequest().options.headers.Authorization, undefined);
    });

    it('sends event search and filter parameters', async () => {
      await listEvents({
        q: 'Tech Summit',
        city: 'Lagos',
        from: '2027-01-01',
        to: '2027-01-31',
        maxPriceCents: 500000,
        onlyAvailable: true,
        sort: 'price',
      });

      const url = new URL(lastRequest().url, 'http://localhost');

      assert.equal(url.pathname, '/api/events');
      assert.equal(url.searchParams.get('q'), 'Tech Summit');
      assert.equal(url.searchParams.get('city'), 'Lagos');
      assert.equal(url.searchParams.get('from'), '2027-01-01');
      assert.equal(url.searchParams.get('to'), '2027-01-31');
      assert.equal(url.searchParams.get('maxPriceCents'), '500000');
      assert.equal(url.searchParams.get('onlyAvailable'), 'true');
      assert.equal(url.searchParams.get('sort'), 'price');
    });

    it('gets one event using an authenticated request', async () => {
      await getEvent('event-123');

      assert.equal(lastRequest().url, '/api/events/event-123');
      assert.equal(
        lastRequest().options.headers.Authorization,
        'Bearer test-jwt-token',
      );
    });

    it('encodes special characters in event IDs', async () => {
      await getEvent('event/123');

      assert.equal(lastRequest().url, '/api/events/event%2F123');
    });
  });

  describe('Authentication', () => {
    it('signs up without an existing token', async () => {
      await signup({
        email: 'attendee@example.com',
        password: 'password123',
        role: 'attendee',
      });

      assert.equal(lastRequest().url, '/api/auth/signup');
      assert.equal(lastRequest().options.method, 'POST');
      assert.equal(lastRequest().options.headers.Authorization, undefined);
      assert.deepEqual(
        JSON.parse(lastRequest().options.body),
        {
          email: 'attendee@example.com',
          password: 'password123',
          role: 'attendee',
        },
      );
    });

    it('logs in without an existing token', async () => {
      await login({
        email: 'attendee@example.com',
        password: 'password123',
      });

      assert.equal(lastRequest().url, '/api/auth/login');
      assert.equal(lastRequest().options.method, 'POST');
      assert.equal(lastRequest().options.headers.Authorization, undefined);
    });

    it('gets the current authenticated user', async () => {
      await getMe();

      assert.equal(lastRequest().url, '/api/auth/me');
      assert.equal(
        lastRequest().options.headers.Authorization,
        'Bearer test-jwt-token',
      );
    });
  });

  describe('Attendee bookings', () => {
    it('creates a booking with the correct request body', async () => {
      await createBooking({ tierId: 'tier-123', quantity: 2 });

      assert.equal(lastRequest().url, '/api/bookings');
      assert.equal(lastRequest().options.method, 'POST');
      assert.deepEqual(
        JSON.parse(lastRequest().options.body),
        { tierId: 'tier-123', quantity: 2 },
      );
    });

    it('lists the authenticated attendee bookings', async () => {
      await getMyBookings();

      assert.equal(lastRequest().url, '/api/bookings');
      assert.equal(lastRequest().options.method, 'GET');
    });

    it('gets a booking using its reference', async () => {
      await getBooking('BOOK-123');

      assert.equal(lastRequest().url, '/api/bookings/BOOK-123');
    });

    it('encodes special characters in booking references', async () => {
      await getBooking('BOOK/123');

      assert.equal(lastRequest().url, '/api/bookings/BOOK%2F123');
    });

    it('sends a payment token', async () => {
      await pay('BOOK-123', 'tok_success');

      assert.equal(lastRequest().url, '/api/bookings/BOOK-123/pay');
      assert.equal(lastRequest().options.method, 'POST');
      assert.deepEqual(
        JSON.parse(lastRequest().options.body),
        { paymentToken: 'tok_success' },
      );
    });

    it('cancels a booking', async () => {
      await cancelBooking('BOOK-123');

      assert.equal(lastRequest().url, '/api/bookings/BOOK-123/cancel');
      assert.equal(lastRequest().options.method, 'POST');
      assert.equal(lastRequest().options.body, undefined);
    });
  });

  describe('Organizer event management', () => {
    it('lists the authenticated organizer events', async () => {
      await getMyEvents();

      assert.equal(lastRequest().url, '/api/organizer/events');
      assert.equal(lastRequest().options.method, 'GET');
    });

    it('creates an event', async () => {
      const details = {
        title: 'Tech Summit',
        city: 'Lagos',
        venue: 'Conference Centre',
      };

      await createEvent(details);

    assert.equal(lastRequest().url, '/api/events');
      assert.equal(lastRequest().options.method, 'POST');
      assert.deepEqual(
        JSON.parse(lastRequest().options.body),
        details,
      );
    });

    it('adds a ticket tier to an event', async () => {
      const details = {
        name: 'General Admission',
        priceCents: 500000,
        capacity: 100,
      };

      await addTier('event-123', details);

      assert.equal(lastRequest().url, '/api/events/event-123/tiers');
      assert.equal(lastRequest().options.method, 'POST');
      assert.deepEqual(
        JSON.parse(lastRequest().options.body),
        details,
      );
    });

    it('publishes an event', async () => {
      await publishEvent('event-123');

      assert.equal(lastRequest().url, '/api/events/event-123/publish');
      assert.equal(lastRequest().options.method, 'POST');
    });

    it('unpublishes an event', async () => {
      await unpublishEvent('event-123');

      assert.equal(lastRequest().url, '/api/events/event-123/unpublish');
      assert.equal(lastRequest().options.method, 'POST');
    });
  });

  describe('API error handling', () => {
    it('converts API errors into errors with status and code', async () => {
      mockFetch({
        error: {
          code: 'NOT_FOUND',
          message: 'Event not found',
        },
      }, 404);

      await assert.rejects(
        getEvent('missing-event'),
        {
          code: 'NOT_FOUND',
          status: 404,
          message: 'Event not found',
        },
      );
    });

    it('reports network failures clearly', async () => {
      globalThis.fetch = async () => {
        throw new Error('Connection refused');
      };

      await assert.rejects(
        listEvents(),
        {
          code: 'NETWORK_ERROR',
          status: 0,
        },
      );
    });

    it('handles an unsuccessful response without JSON', async () => {
      globalThis.fetch = async () => ({
        ok: false,
        status: 500,
        async json() {
          throw new Error('Invalid JSON');
        },
      });

      await assert.rejects(
        getMe(),
        {
          code: 'REQUEST_FAILED',
          status: 500,
        },
      );
    });

    it('sends JSON content type when a request has a body', async () => {
      await createBooking({ tierId: 'tier-123', quantity: 1 });

      assert.equal(
        lastRequest().options.headers['Content-Type'],
        'application/json',
      );
    });

    it('does not send a body for requests without one', async () => {
      await getMyBookings();

      assert.equal(lastRequest().options.body, undefined);
    });
  });
});

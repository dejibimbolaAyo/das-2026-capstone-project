
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  listEvents,
  getEvent,
  signup,
  login,
  createBooking,
  pay,
  listMyBookings,
} from '../public/js/api.js';

async function checkRequest(run, responseBody = {}, ok = true) {
  const originalFetch = globalThis.fetch;
  let capturedRequest;

  globalThis.fetch = async (url, options = {}) => {
    capturedRequest = { url, options };

    return {
      ok,
      status: ok ? 200 : 400,
      json: async () => responseBody,
    };
  };

  try {
    await run(() => capturedRequest);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test('listEvents requests the events endpoint', async () => {
  const events = [{ id: 'event-1', title: 'Tech Summit' }];

  await checkRequest(async getRequest => {
    const result = await listEvents();

    assert.deepEqual(result, events);
    assert.equal(getRequest().url, '/api/events');
  }, events);
});

test('getEvent requests one event by ID', async () => {
  const event = { id: 'event-1', title: 'Tech Summit' };

  await checkRequest(async getRequest => {
    const result = await getEvent('event-1');

    assert.deepEqual(result, event);
    assert.equal(getRequest().url, '/api/events/event-1');
  }, event);
});

test('signup sends registration details', async () => {
  const details = {
    email: 'attendee@example.com',
    password: 'password123',
    role: 'attendee',
  };

  await checkRequest(async getRequest => {
    await signup(details);

    assert.equal(getRequest().url, '/api/auth/signup');
    assert.equal(getRequest().options.method, 'POST');
    assert.deepEqual(
      JSON.parse(getRequest().options.body),
      details
    );
  }, { token: 'test-token' });
});

test('login sends login details', async () => {
  const details = {
    email: 'attendee@example.com',
    password: 'password123',
  };

  await checkRequest(async getRequest => {
    await login(details);

    assert.equal(getRequest().url, '/api/auth/login');
    assert.equal(getRequest().options.method, 'POST');
    assert.deepEqual(
      JSON.parse(getRequest().options.body),
      details
    );
  }, { token: 'test-token' });
});

test('createBooking sends the tier and quantity', async () => {
  await checkRequest(async getRequest => {
    await createBooking('tier-1', 2);

    assert.equal(getRequest().url, '/api/bookings');
    assert.equal(getRequest().options.method, 'POST');
    assert.deepEqual(
      JSON.parse(getRequest().options.body),
      { tierId: 'tier-1', quantity: 2 }
    );
  }, { reference: 'BOOK-123' });
});

test('pay sends a successful payment request for a normal card', async () => {
  await checkRequest(async getRequest => {
    await pay('BOOK-123', '4242 4242 4242 4242');

    assert.equal(
      getRequest().url,
      '/api/bookings/BOOK-123/pay'
    );
    assert.equal(getRequest().options.method, 'POST');
    assert.deepEqual(
      JSON.parse(getRequest().options.body),
      { decline: false }
    );
  }, { status: 'paid' });
});

test('pay sends a declined payment request for the demo decline card', async () => {
  await checkRequest(async getRequest => {
    await pay('BOOK-123', '4000 0000 0000 0002');

    assert.deepEqual(
      JSON.parse(getRequest().options.body),
      { decline: true }
    );
  }, { status: 'declined' });
});

test('listMyBookings requests the current user bookings', async () => {
  const bookings = [{ reference: 'BOOK-123' }];

  await checkRequest(async getRequest => {
    const result = await listMyBookings();

    assert.deepEqual(result, bookings);
    assert.equal(getRequest().url, '/api/bookings');
  }, bookings);
});

test('API requests throw an error when the server responds with an error', async () => {
  await checkRequest(async () => {
    await assert.rejects(
      listEvents(),
      { message: 'Event not found' }
    );
  }, {
    error: {
      message: 'Event not found',
    },
  }, false);
});

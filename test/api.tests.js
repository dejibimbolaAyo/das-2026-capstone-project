import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { createServer } from '../src/http/app.js';
import { createRoutes } from '../src/compose.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';

// Starts the REAL server on a free port with a fresh, empty repository,
// runs the test, and always shuts it down again.
async function withApp(run) {
  const repo = createMemoryRepository();
  const payments = createMockPaymentGateway();
  const server = createServer({
    publicDir: os.tmpdir(),
    routes: createRoutes({ repo, payments }),
    logger: { error() {} },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  async function api(method, path, { user, body, rawBody } = {}) {
    const headers = {};
    if (user) headers['x-user-id'] = user;
    if (body !== undefined || rawBody !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(base + path, {
      method,
      headers,
      body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : undefined };
  }

  // organizer "org1" creates an event with one tier and publishes it
  async function publishedEvent({ capacity = 5, priceCents = 500000, title = 'Lagos Tech Meetup', city = 'Lagos', startsAt = '2026-12-20T17:00:00Z' } = {}) {
    const event = (await api('POST', '/api/events', { user: 'org1', body: { title, city, venue: 'Yaba Hub', startsAt } })).body;
    const tier = (await api('POST', `/api/events/${event.id}/tiers`, { user: 'org1', body: { name: 'General', priceCents, capacity } })).body;
    await api('POST', `/api/events/${event.id}/publish`, { user: 'org1' });
    return { eventId: event.id, tierId: tier.id };
  }

  try {
    await run({ api, payments, publishedEvent });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

const errorShape = (res, status, code) => {
  assert.equal(res.status, status);
  assert.deepEqual(Object.keys(res.body), ['error']);
  assert.deepEqual(Object.keys(res.body.error).sort(), ['code', 'message']);
  assert.equal(res.body.error.code, code);
};

// ---- the whole story, in the order of docs/api-examples.md ----

test('create, publish, book, pay: the whole story through the API', async () => {
  await withApp(async ({ api }) => {
    const event = await api('POST', '/api/events', {
      user: 'org1',
      body: { title: 'Lagos Tech Meetup', city: 'Lagos', venue: 'Yaba Hub', startsAt: '2026-12-20T17:00:00Z' },
    });
    assert.equal(event.status, 201);
    assert.equal(event.body.status, 'draft');

    const tier = await api('POST', `/api/events/${event.body.id}/tiers`, {
      user: 'org1',
      body: { name: 'General', priceCents: 500000, capacity: 3 },
    });
    assert.equal(tier.status, 201);
    assert.equal(tier.body.seatsLeft, 3);

    const published = await api('POST', `/api/events/${event.body.id}/publish`, { user: 'org1' });
    assert.equal(published.status, 200);
    assert.equal(published.body.status, 'published');

    const booking = await api('POST', '/api/bookings', { user: 'ada', body: { tierId: tier.body.id, quantity: 2 } });
    assert.equal(booking.status, 201);
    assert.equal(booking.body.status, 'pending');
    assert.equal(booking.body.amountCents, 1000000);
    assert.match(booking.body.reference, /^[A-Z2-9]{8}$/);

    const paid = await api('POST', `/api/bookings/${booking.body.reference}/pay`, { user: 'ada', body: { paymentToken: 'tok_success' } });
    assert.equal(paid.status, 200);
    assert.equal(paid.body.status, 'paid');
    assert.equal(paid.body.reference, booking.body.reference);
  });
});

// ---- S02 and S03 through the API ----

test('S02: a new event is a draft and is not on the public list', async () => {
  await withApp(async ({ api }) => {
    const created = await api('POST', '/api/events', { user: 'org1', body: { title: 'Draft', city: 'Lagos', startsAt: '2026-12-20T17:00:00Z' } });
    assert.equal(created.body.status, 'draft');
    assert.ok(created.body.id);
    assert.deepEqual((await api('GET', '/api/events')).body.events, []);
  });
});

test('S02: a missing title or city, or a bad date, is VALIDATION and nothing is saved', async () => {
  await withApp(async ({ api }) => {
    for (const bad of [
      { city: 'Lagos', startsAt: '2026-12-20T17:00:00Z' },
      { title: 'T', startsAt: '2026-12-20T17:00:00Z' },
      { title: 'T', city: 'Lagos', startsAt: 'not a date' },
      { title: 'T', city: 'Lagos' },
      { title: 'T', city: 'Lagos', venue: 42, startsAt: '2026-12-20T17:00:00Z' },
    ]) {
      errorShape(await api('POST', '/api/events', { user: 'org1', body: bad }), 400, 'VALIDATION');
    }
  });
});

test('S03: a bad price or capacity is VALIDATION; an unknown event is NOT_FOUND', async () => {
  await withApp(async ({ api }) => {
    const event = (await api('POST', '/api/events', { user: 'org1', body: { title: 'T', city: 'Lagos', startsAt: '2026-12-20T17:00:00Z' } })).body;
    errorShape(await api('POST', `/api/events/${event.id}/tiers`, { user: 'org1', body: { name: 'G', priceCents: 99.5, capacity: 10 } }), 400, 'VALIDATION');
    errorShape(await api('POST', `/api/events/${event.id}/tiers`, { user: 'org1', body: { name: 'G', priceCents: 100, capacity: 0 } }), 400, 'VALIDATION');
    errorShape(await api('POST', '/api/events/missing/tiers', { user: 'org1', body: { name: 'G', priceCents: 100, capacity: 5 } }), 404, 'NOT_FOUND');
  });
});

// ---- S04 through the API ----

test('S04: publishing needs a tier, and unpublishing hides the event again', async () => {
  await withApp(async ({ api }) => {
    const event = (await api('POST', '/api/events', { user: 'org1', body: { title: 'T', city: 'Lagos', startsAt: '2026-12-20T17:00:00Z' } })).body;
    errorShape(await api('POST', `/api/events/${event.id}/publish`, { user: 'org1' }), 409, 'INVALID_STATE');

    await api('POST', `/api/events/${event.id}/tiers`, { user: 'org1', body: { name: 'G', priceCents: 100, capacity: 5 } });
    assert.equal((await api('POST', `/api/events/${event.id}/publish`, { user: 'org1' })).status, 200);
    assert.equal((await api('GET', '/api/events')).body.events.length, 1);

    assert.equal((await api('POST', `/api/events/${event.id}/unpublish`, { user: 'org1' })).status, 200);
    assert.deepEqual((await api('GET', '/api/events')).body.events, []);
    errorShape(await api('POST', `/api/events/${event.id}/unpublish`, { user: 'org1' }), 409, 'INVALID_STATE');
  });
});

test('only the organizer can add tiers, publish or unpublish', async () => {
  await withApp(async ({ api }) => {
    const event = (await api('POST', '/api/events', { user: 'org1', body: { title: 'T', city: 'Lagos', startsAt: '2026-12-20T17:00:00Z' } })).body;
    errorShape(await api('POST', `/api/events/${event.id}/tiers`, { user: 'mallory', body: { name: 'G', priceCents: 1, capacity: 1 } }), 403, 'FORBIDDEN');
    errorShape(await api('POST', `/api/events/${event.id}/publish`, { user: 'mallory' }), 403, 'FORBIDDEN');
  });
});

test('a draft event is visible only to its organizer', async () => {
  await withApp(async ({ api }) => {
    const event = (await api('POST', '/api/events', { user: 'org1', body: { title: 'T', city: 'Lagos', startsAt: '2026-12-20T17:00:00Z' } })).body;
    assert.equal((await api('GET', `/api/events/${event.id}`, { user: 'org1' })).status, 200);
    errorShape(await api('GET', `/api/events/${event.id}`), 404, 'NOT_FOUND');
    errorShape(await api('GET', `/api/events/${event.id}`, { user: 'ada' }), 404, 'NOT_FOUND');
  });
});

test('an event detail lists its tiers with the seats left', async () => {
  await withApp(async ({ api, publishedEvent }) => {
    const { eventId, tierId } = await publishedEvent({ capacity: 5 });
    await api('POST', '/api/bookings', { user: 'ada', body: { tierId, quantity: 2 } });
    const detail = (await api('GET', `/api/events/${eventId}`)).body;
    assert.equal(detail.tiers[0].seatsLeft, 3);
    assert.equal(detail.tiers[0].sold, 2);
  });
});

// ---- S05 through the API ----

test('S05: search, filter and sort through query parameters', async () => {
  await withApp(async ({ api, publishedEvent }) => {
    await publishedEvent({ title: 'Lagos Tech Meetup', city: 'Lagos', priceCents: 500000, startsAt: '2026-12-20T17:00:00Z' });
    await publishedEvent({ title: 'Abuja Jazz Night', city: 'Abuja', priceCents: 900000, startsAt: '2026-12-10T19:00:00Z' });
    await publishedEvent({ title: 'Cheap Lagos Show', city: 'LAGOS', priceCents: 100000, startsAt: '2026-12-15T12:00:00Z' });
    const titles = async (query) => (await api('GET', `/api/events${query}`)).body.events.map((e) => e.title);

    assert.deepEqual(await titles(''), ['Abuja Jazz Night', 'Cheap Lagos Show', 'Lagos Tech Meetup']);
    assert.deepEqual(await titles('?q=JAZZ'), ['Abuja Jazz Night']);
    assert.deepEqual(await titles('?city=lagos'), ['Cheap Lagos Show', 'Lagos Tech Meetup']);
    assert.deepEqual(await titles('?maxPriceCents=500000&sort=price'), ['Cheap Lagos Show', 'Lagos Tech Meetup']);
    assert.deepEqual(await titles('?to=2026-12-15'), ['Abuja Jazz Night', 'Cheap Lagos Show']);
  });
});

test('S05: a bad date, price or sort option is VALIDATION', async () => {
  await withApp(async ({ api }) => {
    for (const query of ['?from=yesterday', '?maxPriceCents=99.5', '?maxPriceCents=abc', '?sort=popularity', '?onlyAvailable=maybe']) {
      errorShape(await api('GET', `/api/events${query}`), 400, 'VALIDATION');
    }
  });
});

test('S05: draft events never appear in search', async () => {
  await withApp(async ({ api, publishedEvent }) => {
    await publishedEvent({ title: 'Public' });
    await api('POST', '/api/events', { user: 'org1', body: { title: 'Secret draft', city: 'Lagos', startsAt: '2026-12-20T17:00:00Z' } });
    assert.deepEqual((await api('GET', '/api/events')).body.events.map((e) => e.title), ['Public']);
  });
});

// ---- S06 through the API ----

test('S06: booking 2 of 3 seats leaves 1; booking 2 of 1 is SOLD_OUT and changes nothing', async () => {
  await withApp(async ({ api, publishedEvent }) => {
    const { eventId, tierId } = await publishedEvent({ capacity: 3 });
    assert.equal((await api('POST', '/api/bookings', { user: 'ada', body: { tierId, quantity: 2 } })).status, 201);
    errorShape(await api('POST', '/api/bookings', { user: 'bayo', body: { tierId, quantity: 2 } }), 409, 'SOLD_OUT');
    assert.equal((await api('GET', `/api/events/${eventId}`)).body.tiers[0].seatsLeft, 1);
  });
});

test('S06: a quantity of 0, negative, fractional, text or over 10 is VALIDATION', async () => {
  await withApp(async ({ api, publishedEvent }) => {
    const { tierId } = await publishedEvent({ capacity: 50 });
    for (const quantity of [0, -1, 1.5, 11, '2', null]) {
      errorShape(await api('POST', '/api/bookings', { user: 'ada', body: { tierId, quantity } }), 400, 'VALIDATION');
    }
  });
});

test('S06: an unknown tier is NOT_FOUND; a draft or unpublished event cannot be booked', async () => {
  await withApp(async ({ api, publishedEvent }) => {
    errorShape(await api('POST', '/api/bookings', { user: 'ada', body: { tierId: 'missing', quantity: 1 } }), 404, 'NOT_FOUND');
    const { eventId, tierId } = await publishedEvent();
    await api('POST', `/api/events/${eventId}/unpublish`, { user: 'org1' });
    errorShape(await api('POST', '/api/bookings', { user: 'ada', body: { tierId, quantity: 1 } }), 409, 'INVALID_STATE');
  });
});

// ---- S07: pay ----

test('S07: a declined card is PAYMENT_DECLINED, the booking stays pending, and trying again works', async () => {
  await withApp(async ({ api, publishedEvent }) => {
    const { tierId } = await publishedEvent();
    const { reference } = (await api('POST', '/api/bookings', { user: 'ada', body: { tierId, quantity: 1 } })).body;

    errorShape(await api('POST', `/api/bookings/${reference}/pay`, { user: 'ada', body: { paymentToken: 'tok_declined' } }), 402, 'PAYMENT_DECLINED');
    assert.equal((await api('GET', `/api/bookings/${reference}`, { user: 'ada' })).body.status, 'pending');

    const retry = await api('POST', `/api/bookings/${reference}/pay`, { user: 'ada', body: { paymentToken: 'tok_success' } });
    assert.equal(retry.body.status, 'paid');
  });
});

test('S07: paying a cancelled booking is INVALID_TRANSITION and the card is never charged', async () => {
  await withApp(async ({ api, payments, publishedEvent }) => {
    const { tierId } = await publishedEvent();
    const { reference } = (await api('POST', '/api/bookings', { user: 'ada', body: { tierId, quantity: 1 } })).body;
    await api('POST', `/api/bookings/${reference}/cancel`, { user: 'ada' });
    errorShape(await api('POST', `/api/bookings/${reference}/pay`, { user: 'ada' }), 409, 'INVALID_TRANSITION');
    assert.equal(payments.charges.length, 0);
  });
});

test('S07: paying twice is refused and the card is charged only once', async () => {
  await withApp(async ({ api, payments, publishedEvent }) => {
    const { tierId } = await publishedEvent();
    const { reference } = (await api('POST', '/api/bookings', { user: 'ada', body: { tierId, quantity: 1 } })).body;
    assert.equal((await api('POST', `/api/bookings/${reference}/pay`, { user: 'ada' })).status, 200);
    errorShape(await api('POST', `/api/bookings/${reference}/pay`, { user: 'ada' }), 409, 'INVALID_TRANSITION');
    assert.equal(payments.charges.length, 1);
  });
});

test('S07: only the person who made the booking can pay or see it', async () => {
  await withApp(async ({ api, payments, publishedEvent }) => {
    const { tierId } = await publishedEvent();
    const { reference } = (await api('POST', '/api/bookings', { user: 'ada', body: { tierId, quantity: 1 } })).body;
    errorShape(await api('POST', `/api/bookings/${reference}/pay`, { user: 'bayo' }), 403, 'FORBIDDEN');
    errorShape(await api('GET', `/api/bookings/${reference}`, { user: 'bayo' }), 403, 'FORBIDDEN');
    assert.equal(payments.charges.length, 0);
  });
});

test('S07: a card number is refused; only payment tokens are accepted', async () => {
  await withApp(async ({ api, payments, publishedEvent }) => {
    const { tierId } = await publishedEvent();
    const { reference } = (await api('POST', '/api/bookings', { user: 'ada', body: { tierId, quantity: 1 } })).body;
    const res = await api('POST', `/api/bookings/${reference}/pay`, { user: 'ada', body: { paymentToken: '4242424242424242' } });
    errorShape(res, 400, 'VALIDATION');
    assert.doesNotMatch(JSON.stringify(res.body), /4242/);
    assert.equal(payments.charges.length, 0);
  });
});

test('a booking reference can be typed in lowercase', async () => {
  await withApp(async ({ api, publishedEvent }) => {
    const { tierId } = await publishedEvent();
    const { reference } = (await api('POST', '/api/bookings', { user: 'ada', body: { tierId, quantity: 1 } })).body;
    const res = await api('GET', `/api/bookings/${reference.toLowerCase()}`, { user: 'ada' });
    assert.equal(res.status, 200);
    assert.equal(res.body.reference, reference);
  });
});

// ---- cancel ----

test('cancelling an unpaid booking gives the seats back; cancelling again is INVALID_TRANSITION', async () => {
  await withApp(async ({ api, publishedEvent }) => {
    const { eventId, tierId } = await publishedEvent({ capacity: 3 });
    const { reference } = (await api('POST', '/api/bookings', { user: 'ada', body: { tierId, quantity: 2 } })).body;
    assert.equal((await api('GET', `/api/events/${eventId}`)).body.tiers[0].seatsLeft, 1);

    const cancelled = await api('POST', `/api/bookings/${reference}/cancel`, { user: 'ada' });
    assert.equal(cancelled.body.status, 'cancelled');
    assert.equal((await api('GET', `/api/events/${eventId}`)).body.tiers[0].seatsLeft, 3);

    errorShape(await api('POST', `/api/bookings/${reference}/cancel`, { user: 'ada' }), 409, 'INVALID_TRANSITION');
    assert.equal((await api('GET', `/api/events/${eventId}`)).body.tiers[0].seatsLeft, 3);
  });
});

test('a paid booking cannot be cancelled yet', async () => {
  await withApp(async ({ api, publishedEvent }) => {
    const { eventId, tierId } = await publishedEvent({ capacity: 3 });
    const { reference } = (await api('POST', '/api/bookings', { user: 'ada', body: { tierId, quantity: 1 } })).body;
    await api('POST', `/api/bookings/${reference}/pay`, { user: 'ada' });
    errorShape(await api('POST', `/api/bookings/${reference}/cancel`, { user: 'ada' }), 409, 'INVALID_STATE');
    assert.equal((await api('GET', `/api/events/${eventId}`)).body.tiers[0].seatsLeft, 2);
  });
});

test('an unknown booking is NOT_FOUND', async () => {
  await withApp(async ({ api }) => {
    errorShape(await api('POST', '/api/bookings/NOSUCHREF/pay', { user: 'ada' }), 404, 'NOT_FOUND');
    errorShape(await api('POST', '/api/bookings/NOSUCHREF/cancel', { user: 'ada' }), 404, 'NOT_FOUND');
  });
});

// ---- errors always come back in the same shape ----

test('a missing x-user-id header is UNAUTHENTICATED', async () => {
  await withApp(async ({ api }) => {
    errorShape(await api('POST', '/api/events', { body: { title: 'T', city: 'Lagos', startsAt: '2026-12-20T17:00:00Z' } }), 401, 'UNAUTHENTICATED');
    errorShape(await api('POST', '/api/bookings', { body: { tierId: 'x', quantity: 1 } }), 401, 'UNAUTHENTICATED');
  });
});

test('a body that is not a JSON object is VALIDATION, and bad JSON is BAD_JSON', async () => {
  await withApp(async ({ api }) => {
    errorShape(await api('POST', '/api/events', { user: 'org1', body: [1, 2] }), 400, 'VALIDATION');
    errorShape(await api('POST', '/api/events', { user: 'org1', body: 'text' }), 400, 'VALIDATION');
    errorShape(await api('POST', '/api/events', { user: 'org1', rawBody: '{"title": ' }), 400, 'BAD_JSON');
  });
});

test('an unknown API path and a wrong method keep the same error shape', async () => {
  await withApp(async ({ api }) => {
    errorShape(await api('GET', '/api/nothing'), 404, 'NOT_FOUND');
    errorShape(await api('DELETE', '/api/events'), 405, 'METHOD_NOT_ALLOWED');
  });
});
import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { createServer } from '../src/http/app.js';
import { createRoutes } from '../src/compose.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';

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

  async function api(method, path, { token, body } = {}) {
    const headers = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, body: data };
  }

  try {
    await run({ api });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('Build 7: signup, login, and invalid password rejection', async () => {
  await withApp(async ({ api }) => {
    const signup = await api('POST', '/api/auth/signup', {
      body: { name: 'Ada', email: 'ada@example.com', password: 'password123', role: 'attendee' },
    });
    assert.equal(signup.status, 201);
    assert.ok(signup.body.token);
    assert.equal(signup.body.user.role, 'attendee');

    const dup = await api('POST', '/api/auth/signup', {
      body: { name: 'Ada 2', email: 'ada@example.com', password: 'password123', role: 'attendee' },
    });
    assert.equal(dup.status, 409);

    const badLogin = await api('POST', '/api/auth/login', {
      body: { email: 'ada@example.com', password: 'wrongpassword' },
    });
    assert.equal(badLogin.status, 401);

    const goodLogin = await api('POST', '/api/auth/login', {
      body: { email: 'ada@example.com', password: 'password123' },
    });
    assert.equal(goodLogin.status, 200);
    assert.ok(goodLogin.body.token);
  });
});

test('Build 7: bad or forged Bearer token is rejected with 401', async () => {
  await withApp(async ({ api }) => {
    const res = await api('GET', '/api/auth/me', { token: 'not.a.valid.token' });
    assert.equal(res.status, 401);
  });
});

test('Build 7: role enforcement and data isolation between users', async () => {
  await withApp(async ({ api }) => {
    const org1 = await api('POST', '/api/auth/signup', {
      body: { name: 'Org One', email: 'org1@example.com', password: 'password123', role: 'organizer' },
    });
    const org2 = await api('POST', '/api/auth/signup', {
      body: { name: 'Org Two', email: 'org2@example.com', password: 'password123', role: 'organizer' },
    });
    const att1 = await api('POST', '/api/auth/signup', {
      body: { name: 'Att One', email: 'att1@example.com', password: 'password123', role: 'attendee' },
    });
    const att2 = await api('POST', '/api/auth/signup', {
      body: { name: 'Att Two', email: 'att2@example.com', password: 'password123', role: 'attendee' },
    });

    // Attendee cannot create an event (403)
    const forbiddenCreate = await api('POST', '/api/events', {
      token: att1.body.token,
      body: { title: 'Nope', city: 'Lagos', venue: 'Hall', startsAt: '2026-12-20T18:00:00Z' },
    });
    assert.equal(forbiddenCreate.status, 403);

    // Org 1 creates event, adds tier, publishes
    const ev = await api('POST', '/api/events', {
      token: org1.body.token,
      body: { title: 'Lagos Tech', city: 'Lagos', venue: 'Landmark', startsAt: '2026-12-20T18:00:00Z' },
    });
    assert.equal(ev.status, 201);

    // Org 2 cannot add a tier to Org 1's event (403)
    const org2Edit = await api('POST', `/api/events/${ev.body.id}/tiers`, {
      token: org2.body.token,
      body: { name: 'Hijack', priceCents: 1000, capacity: 10 },
    });
    assert.equal(org2Edit.status, 403);

    const tier = await api('POST', `/api/events/${ev.body.id}/tiers`, {
      token: org1.body.token,
      body: { name: 'General', priceCents: 500000, capacity: 10 },
    });
    assert.equal(tier.status, 201);

    const pub = await api('POST', `/api/events/${ev.body.id}/publish`, { token: org1.body.token });
    assert.equal(pub.status, 200);

    // Attendee 1 books a ticket
    const booking = await api('POST', '/api/bookings', {
      token: att1.body.token,
      body: { tierId: tier.body.id, quantity: 1 },
    });
    assert.equal(booking.status, 201);

    // Attendee 2 cannot read Attendee 1's booking (403)
    const snooping = await api('GET', `/api/bookings/${booking.body.reference}`, {
      token: att2.body.token,
    });
    assert.equal(snooping.status, 403);

    // Attendee 1 sees their own booking in GET /api/bookings
    const mine = await api('GET', '/api/bookings', { token: att1.body.token });
    assert.equal(mine.status, 200);
    assert.equal(mine.body.bookings.length, 1);
    assert.equal(mine.body.bookings[0].reference, booking.body.reference);
  });
});
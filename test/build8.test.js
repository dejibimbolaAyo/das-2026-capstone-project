import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { calculateRefund } from '../src/domain/refundPolicy.js';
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
    await run({ api, payments });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('Build 8: refund policy boundaries (100%, 50%, 0%)', () => {
  const eventStartsAt = '2026-12-20T18:00:00Z';

  const full = calculateRefund({ amountCents: 10000, eventStartsAt, now: '2026-12-10T18:00:00Z' });
  assert.equal(full.percent, 100);
  assert.equal(full.refundCents, 10000);

  const half = calculateRefund({ amountCents: 10000, eventStartsAt, now: '2026-12-17T18:00:00Z' });
  assert.equal(half.percent, 50);
  assert.equal(half.refundCents, 5000);

  const none = calculateRefund({ amountCents: 10000, eventStartsAt, now: '2026-12-20T12:00:00Z' });
  assert.equal(none.percent, 0);
  assert.equal(none.refundCents, 0);
});

test('Build 8: refunding a paid booking releases seats and offers waitlist', async () => {
  await withApp(async ({ api, payments }) => {
    const org = await api('POST', '/api/auth/signup', {
      body: { name: 'Org', email: 'org@test.com', password: 'password123', role: 'organizer' },
    });
    const u1 = await api('POST', '/api/auth/signup', {
      body: { name: 'User 1', email: 'u1@test.com', password: 'password123', role: 'attendee' },
    });
    const u2 = await api('POST', '/api/auth/signup', {
      body: { name: 'User 2', email: 'u2@test.com', password: 'password123', role: 'attendee' },
    });

    // Event far in the future (100% refund eligible)
    const ev = await api('POST', '/api/events', {
      token: org.body.token,
      body: { title: 'Future Fest', city: 'Lagos', venue: 'Arena', startsAt: '2027-06-01T18:00:00Z' },
    });
    const tier = await api('POST', `/api/events/${ev.body.id}/tiers`, {
      token: org.body.token,
      body: { name: 'VIP', priceCents: 20000, capacity: 1 },
    });
    await api('POST', `/api/events/${ev.body.id}/publish`, { token: org.body.token });

    // Cannot join waitlist before sold out
    const earlyWait = await api('POST', `/api/tiers/${tier.body.id}/waitlist`, { token: u2.body.token });
    assert.equal(earlyWait.status, 409);

    // User 1 books & pays for the only seat
    const b1 = await api('POST', '/api/bookings', {
      token: u1.body.token,
      body: { tierId: tier.body.id, quantity: 1 },
    });
    await api('POST', `/api/bookings/${b1.body.reference}/pay`, {
      token: u1.body.token,
      body: { paymentToken: 'tok_success' },
    });

    // User 2 joins waitlist now that it's sold out
    const wait = await api('POST', `/api/tiers/${tier.body.id}/waitlist`, { token: u2.body.token });
    assert.equal(wait.status, 201);
    assert.equal(wait.body.status, 'waiting');

    // User 1 refunds -> 100% refunded, seat released, User 2 offered
    const ref = await api('POST', `/api/bookings/${b1.body.reference}/refund`, { token: u1.body.token });
    assert.equal(ref.status, 200);
    assert.equal(ref.body.status, 'refunded');
    assert.equal(ref.body.refund.percent, 100);
    assert.equal(payments.refunds.length, 1);

    // User 2 sees 'offered' and claims the seat
    const wl = await api('GET', '/api/waitlist', { token: u2.body.token });
    assert.equal(wl.body.entries[0].status, 'offered');

    const claimed = await api('POST', `/api/waitlist/${wait.body.id}/claim`, { token: u2.body.token });
    assert.equal(claimed.status, 201);
    assert.equal(claimed.body.entry.status, 'claimed');
    assert.equal(claimed.body.booking.status, 'pending');
  });
});

test('Build 8: stale pending bookings expire and release seats', async () => {
  await withApp(async ({ api }) => {
    const org = await api('POST', '/api/auth/signup', {
      body: { name: 'Org', email: 'org2@test.com', password: 'password123', role: 'organizer' },
    });
    const u1 = await api('POST', '/api/auth/signup', {
      body: { name: 'User 1', email: 'u3@test.com', password: 'password123', role: 'attendee' },
    });

    const ev = await api('POST', '/api/events', {
      token: org.body.token,
      body: { title: 'Expiry Show', city: 'Abuja', venue: 'Hall', startsAt: '2027-06-01T18:00:00Z' },
    });
    const tier = await api('POST', `/api/events/${ev.body.id}/tiers`, {
      token: org.body.token,
      body: { name: 'GA', priceCents: 5000, capacity: 1 },
    });
    await api('POST', `/api/events/${ev.body.id}/publish`, { token: org.body.token });

    const b1 = await api('POST', '/api/bookings', {
      token: u1.body.token,
      body: { tierId: tier.body.id, quantity: 1 },
    });
    assert.equal(b1.status, 201);

    // Simulate 20 minutes later
    const future = new Date(Date.now() + 20 * 60 * 1000).toISOString();
    const exp = await api('POST', '/api/admin/expire', {
      token: org.body.token,
      body: { now: future, pendingTtlMinutes: 15 },
    });
    assert.equal(exp.status, 200);
    assert.equal(exp.body.expiredBookings, 1);

    const check = await api('GET', `/api/bookings/${b1.body.reference}`, { token: u1.body.token });
    assert.equal(check.body.status, 'cancelled');
  });
});
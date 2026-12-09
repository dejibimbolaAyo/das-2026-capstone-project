// The browser pages (plain HTML, CSS and JavaScript in public/, no framework).
// There is no browser in the test suite, so this checks what can be checked:
//   - every page is allowed by our strict Content-Security-Policy
//   - every file a page or module refers to exists
//   - page code never writes text as HTML
//   - the api.js seam works against the real server, for all three roles

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTicketingServer } from '../src/server.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import * as api from '../public/js/api.js';
import { clearSession, homeFor, loadSession, safeNext, saveSession } from '../public/js/session.js';
import { parseNairaToCents } from '../public/js/ui.js';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));

function walk(directory) {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}
const files = walk(PUBLIC);
const pages = files.filter((file) => file.endsWith('.html'));
const scripts = files.filter((file) => file.endsWith('.js'));
const rel = (file) => file.slice(PUBLIC.length).replaceAll('\\', '/');

describe('pages and the Content-Security-Policy', () => {
  it('has the pages the course asks for', () => {
    for (const name of ['index.html', 'event.html', 'login.html', 'tickets.html', 'organizer.html', 'checkin.html']) {
      assert.ok(existsSync(join(PUBLIC, name)), `${name} exists`);
    }
  });

  for (const page of pages) {
    it(`${rel(page)} has no inline script, inline style or inline event handler`, () => {
      const html = readFileSync(page, 'utf8');
      for (const [, attributes, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
        assert.match(attributes, /\bsrc=/, 'every script has a src');
        assert.equal(body.trim(), '', 'no code inside a script tag');
      }
      assert.doesNotMatch(html, /<style\b/i);
      assert.doesNotMatch(html, /\sstyle=/i);
      assert.doesNotMatch(html, /\son[a-z]+=/i);
    });

    it(`${rel(page)} refers only to files that exist`, () => {
      const html = readFileSync(page, 'utf8');
      for (const [, url] of html.matchAll(/(?:src|href)="(\/[^"#?]*)"/g)) {
        if (url === '/' || url === '/docs' || /^\/(login|tickets|organizer|checkin|event)$/.test(url)) continue;
        assert.ok(existsSync(join(PUBLIC, url)), `${rel(page)} refers to ${url}`);
      }
    });
  }

  for (const script of scripts) {
    it(`${rel(script)} imports only files that exist and never writes HTML`, () => {
      const code = readFileSync(script, 'utf8');
      for (const [, path] of code.matchAll(/from\s+'(\.[^']+)'/g)) {
        assert.ok(existsSync(resolve(dirname(script), path)), `${rel(script)} imports ${path}`);
      }
      assert.doesNotMatch(code, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/);
    });
  }

  it('every page is served with the strict policy', async () => {
    const server = createTicketingServer({ repository: createMemoryRepository(), authSecret: 'a'.repeat(20), ticketSecret: 'b'.repeat(20) });
    await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      for (const path of ['/', '/event', '/login', '/tickets', '/organizer', '/checkin']) {
        const response = await fetch(base + path);
        assert.equal(response.status, 200, path);
        assert.match(response.headers.get('content-security-policy'), /script-src 'self'(;|$)/, path);
        await response.arrayBuffer();
      }
    } finally {
      await new Promise((resolveClose) => server.close(resolveClose));
    }
  });
});

describe('small helpers', () => {
  it('turns naira text into whole cents without floating point', () => {
    assert.equal(parseNairaToCents('2500'), 250000);
    assert.equal(parseNairaToCents('2500.5'), 250050);
    assert.equal(parseNairaToCents('19.99'), 1999);
    assert.equal(parseNairaToCents('0'), 0);
    for (const bad of ['', 'abc', '-5', '1.234', '1e3', '12.', ' ']) assert.equal(parseNairaToCents(bad), null);
  });

  it('only follows a login redirect to a path on this site', () => {
    assert.equal(safeNext('/tickets'), '/tickets');
    assert.equal(safeNext('/event?id=1&booking=A'), '/event?id=1&booking=A');
    for (const bad of ['https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)', '', null, undefined]) {
      assert.equal(safeNext(bad), null);
    }
  });

  it('sends each role to its own page after login', () => {
    assert.equal(homeFor('organizer'), '/organizer');
    assert.equal(homeFor('staff'), '/checkin');
    assert.equal(homeFor('attendee'), '/');
  });
});

describe('the api.js seam against the real server', () => {
  let server;
  const storage = new Map();
  let expiredCalls = 0;

  before(async () => {
    globalThis.localStorage = {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: (key) => storage.delete(key),
    };
    server = createTicketingServer({ repository: createMemoryRepository(), authSecret: 'a'.repeat(20), ticketSecret: 'b'.repeat(20) });
    await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
    api.setApiBase(`http://127.0.0.1:${server.address().port}`);
    api.setSessionExpiredHandler(() => {
      expiredCalls += 1;
    });
  });

  after(async () => {
    delete globalThis.localStorage;
    await new Promise((resolveClose) => server.close(resolveClose));
  });

  const asUser = async (name, role) => {
    saveSession(await api.signup({ name, email: `${name}@example.com`, password: 'password-123', role }));
    assert.equal(loadSession().user.role, role);
  };

  it('runs the whole path: organizer, attendee, staff', async () => {
    await asUser('olu', 'organizer');
    const event = await api.createEvent({ title: 'Gala', city: 'Lagos', venue: 'Hall', startsAt: '2027-02-01T17:00:00Z' });
    await api.addTier(event.id, { name: 'General', priceCents: 250050, capacity: 3 });
    await api.publishEvent(event.id);
    assert.equal((await api.listMyEvents())[0].tiers[0].priceCents, 250050);

    await asUser('sam', 'staff');
    saveSession(await api.login({ email: 'olu@example.com', password: 'password-123' }));
    await api.assignStaff(event.id, 'sam@example.com');

    await asUser('ada', 'attendee');
    const page = await api.listEvents({ q: 'gala', limit: 5 });
    assert.equal(page.total, 1);
    const tier = (await api.getEvent(event.id)).tiers[0];
    const booking = await api.createBooking({ tierId: tier.id, quantity: 1 });
    assert.equal(booking.status, 'pending');
    assert.ok(new Date(booking.holdUntil) > new Date(), 'a hold time is worked out');
    assert.equal((await api.getBooking(booking.reference)).reference, booking.reference);
    await assert.rejects(api.getTicket(booking.reference), (error) => error.code === 'INVALID_STATE');
    assert.equal((await api.pay(booking.reference, 'tok_success')).status, 'paid');
    const { code } = await api.getTicket(booking.reference);
    assert.equal((await api.listMyBookings())[0].reference, booking.reference);
    const preview = await api.refundPreview(booking.reference);
    assert.equal(preview.percent, 100);

    saveSession(await api.login({ email: 'sam@example.com', password: 'password-123' }));
    assert.equal((await api.listStaffEvents())[0].id, event.id);
    assert.equal((await api.checkin(event.id, code)).reference, booking.reference);
    await assert.rejects(api.checkin(event.id, code), (error) => error.code === 'ALREADY_USED');
    await assert.rejects(api.checkin(event.id, 'made-up'), (error) => error.code === 'INVALID_TICKET');
  });

  it('forgets a token the server refuses, and tells the page', async () => {
    saveSession({ token: 'not.a.token', user: { id: 'x', name: 'x', role: 'attendee' } });
    await assert.rejects(api.listMyBookings(), (error) => error.code === 'UNAUTHENTICATED');
    assert.equal(loadSession(), null);
    assert.equal(expiredCalls, 1);
  });

  it('says so when the server cannot be reached', async () => {
    clearSession();
    api.setApiBase('http://127.0.0.1:1');
    await assert.rejects(api.listEvents(), (error) => error.code === 'NETWORK');
  });
});

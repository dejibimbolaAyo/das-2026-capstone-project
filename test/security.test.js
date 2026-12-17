import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer } from '../src/http/app.js';
import { Router } from '../src/http/router.js';

const EXPECTED_HEADERS = {
  'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'geolocation=(), camera=()',
};

describe('HTTP security protections', () => {
  const router = new Router();
  router.get('/api/test', () => ({ status: 200, body: { ok: true } }));
  router.post('/api/checkins', () => ({ status: 200, body: { ok: true } }));
  router.post('/api/auth/login', () => ({ status: 200, body: { ok: true } }));
  const server = createAppServer({ router });
  let baseUrl;

  before(async () => {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });

  it('sets all five security headers on health and API responses', async () => {
    for (const path of ['/health', '/api/test']) {
      const response = await fetch(`${baseUrl}${path}`);
      assert.equal(response.status, 200);
      for (const [name, expected] of Object.entries(EXPECTED_HEADERS)) {
        assert.equal(response.headers.get(name), expected, `${name} on ${path}`);
      }
    }
  });

  it('limits check-in and login requests after 20 per IP and supplies Retry-After', async () => {
    for (const path of ['/api/checkins', '/api/auth/login']) {
      for (let index = 0; index < 20; index += 1) {
        const allowed = await fetch(`${baseUrl}${path}`, { method: 'POST' });
        assert.equal(allowed.status, 200, `${path} request ${index + 1}`);
      }
      const limited = await fetch(`${baseUrl}${path}`, { method: 'POST' });
      assert.equal(limited.status, 429);
      assert.equal((await limited.json()).error.code, 'RATE_LIMITED');
      assert.ok(Number(limited.headers.get('retry-after')) >= 1);
      for (const [name, expected] of Object.entries(EXPECTED_HEADERS)) {
        assert.equal(limited.headers.get(name), expected);
      }
    }
  });
});

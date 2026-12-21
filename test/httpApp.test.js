import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer } from '../src/http/app.js';
import { Router } from '../src/http/router.js';

describe('HTTP app', () => {
  const server = createAppServer();
  let baseUrl;

  before(async () => {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });

    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  });

  it('answers a real GET /health request with JSON', async () => {
    const response = await fetch(`${baseUrl}/health`);

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok' });
  });

  it('applies security headers to API, error and static responses', async () => {
    const paths = ['/health', '/api/missing', '/'];

    for (const path of paths) {
      const response = await fetch(`${baseUrl}${path}`);

      assert.ok(response.headers.get('content-security-policy'));
      assert.match(
        response.headers.get('content-security-policy'),
        /script-src 'self'/,
      );
      assert.equal(
        response.headers.get('x-content-type-options'),
        'nosniff',
      );
      assert.equal(
        response.headers.get('referrer-policy'),
        'strict-origin-when-cross-origin',
      );
      assert.equal(response.headers.get('x-frame-options'), 'DENY');
    }
  });

  it('uses the shared JSON error shape for an unknown API route', async () => {
    const response = await fetch(`${baseUrl}/api/missing`);

    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), {
      error: {
        code: 'NOT_FOUND',
        message: 'API route not found',
      },
    });
  });

  it('rejects malformed JSON without exposing a stack trace', async () => {
    const response = await fetch(`${baseUrl}/health`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{',
    });

    const payload = await response.json();

    assert.equal(response.status, 400);
    assert.deepEqual(Object.keys(payload), ['error']);
    assert.deepEqual(Object.keys(payload.error), ['code', 'message']);
    assert.equal(payload.error.code, 'INVALID_JSON');
    assert.equal('stack' in payload, false);
  });

  it('serves the public index', async () => {
    const response = await fetch(`${baseUrl}/`);

    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/html/);
    assert.match(await response.text(), /Event Ticketing/);
  });

  it('serves documentation paths with the documentation security policy', async () => {
    for (const path of ['/docs', '/docs.html']) {
      const response = await fetch(`${baseUrl}${path}`);

      assert.equal(response.status, 200);
      assert.match(await response.text(), /\/js\/docs\.js/);

      const policy = response.headers.get('content-security-policy');

      assert.match(policy, /style-src 'self' 'unsafe-inline'/);
      assert.match(policy, /connect-src 'self' https:\/\/cdn\.jsdelivr\.net/);
    }
  });
  it('does not serve files outside public', async () => {
    const response = await fetch(`${baseUrl}/%2e%2e%2fREADME.md`);

    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), {
      error: {
        code: 'NOT_FOUND',
        message: 'File not found',
      },
    });
  });
});

describe('HTTP rate limiting', () => {
  const router = new Router();

  router.post('/api/auth/login', () => ({
    status: 200,
    body: { ok: true },
  }));

  router.post('/api/checkin', () => ({
    status: 200,
    body: { ok: true },
  }));

  const server = createAppServer({
    router,
    loginRateLimit: {
      limit: 2,
      windowMs: 60_000,
    },
    checkinRateLimit: {
      limit: 1,
      windowMs: 60_000,
    },
  });

  let baseUrl;

  before(async () => {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });

    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  });

  it('limits repeated login requests from the same IP', async () => {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const response = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
      });

      assert.equal(response.status, 200);
    }

    const blocked = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
    });

    assert.equal(blocked.status, 429);
    assert.deepEqual(await blocked.json(), {
      error: {
        code: 'TOO_MANY_REQUESTS',
        message: 'Too many requests. Please try again later.',
      },
    });
  });

  it('uses a separate rate limit for check-in requests', async () => {
    const first = await fetch(`${baseUrl}/api/checkin`, {
      method: 'POST',
    });

    assert.equal(first.status, 200);

    const second = await fetch(`${baseUrl}/api/checkin`, {
      method: 'POST',
    });

    assert.equal(second.status, 429);
    assert.deepEqual(
      (await second.json()).error.code,
      'TOO_MANY_REQUESTS',
    );
  });
});
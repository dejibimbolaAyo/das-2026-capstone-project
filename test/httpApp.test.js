
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/http/app.js';

describe('HTTP application', () => {
  it('responds to a real HTTP request at /health', async () => {
    const app = createApp();

    await new Promise((resolve) => app.listen(0, resolve));

    try {
      const address = app.address();
      const response = await fetch(
        `http://127.0.0.1:${address.port}/health`
      );

      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { status: 'ok' });
    } finally {
      await new Promise((resolve) => app.close(resolve));
    }
  });

  it('returns JSON 404 for unknown API routes', async () => {
    const app = createApp();

    await new Promise((resolve) => app.listen(0, resolve));

    try {
      const response = await fetch(
        `http://127.0.0.1:${app.address().port}/api/unknown`
      );

      assert.equal(response.status, 404);
      assert.deepEqual(await response.json(), {
        error: {
          code: 'NOT_FOUND',
          message: 'API route not found',
        },
      });
    } finally {
      await new Promise((resolve) => app.close(resolve));
    }
  });

  it('returns JSON 400 for malformed JSON', async () => {
    const app = createApp();

    await new Promise((resolve) => app.listen(0, resolve));

    try {
      const response = await fetch(
        `http://127.0.0.1:${app.address().port}/api/bookings`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{invalid json',
        }
      );

      assert.equal(response.status, 400);
      assert.equal((await response.json()).error.code, 'BAD_JSON');
    } finally {
      await new Promise((resolve) => app.close(resolve));
    }
  });

  it('blocks paths that try to escape the public directory', async () => {
    const app = createApp();

    await new Promise((resolve) => app.listen(0, resolve));

    try {
      const response = await fetch(
        `http://127.0.0.1:${app.address().port}/%2e%2e%2fpackage.json`
      );

      assert.equal(response.status, 403);
    } finally {
      await new Promise((resolve) => app.close(resolve));
    }
  });
});


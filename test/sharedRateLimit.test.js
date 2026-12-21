
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createAppServer } from '../src/http/app.js';
import { Router } from '../src/http/router.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';

describe('Shared SQLite rate limiting', () => {
  const directory = mkdtempSync(join(tmpdir(), 'capstone-rate-limit-'));
  const databasePath = join(directory, 'shared.sqlite');

  const repositoryA = createSqliteRepository({ path: databasePath });
  const repositoryB = createSqliteRepository({ path: databasePath });

  function createTestServer(repository) {
    const router = new Router();

    router.post('/api/auth/login', () => ({
      status: 200,
      body: { ok: true },
    }));

    router.post('/api/checkin', () => ({
      status: 200,
      body: { ok: true },
    }));

    return createAppServer({
      router,
      repository,
      loginRateLimit: { limit: 1, windowMs: 60_000 },
      checkinRateLimit: { limit: 1, windowMs: 60_000 },
    });
  }

  const serverA = createTestServer(repositoryA);
  const serverB = createTestServer(repositoryB);

  let urlA;
  let urlB;

  before(async () => {
    await Promise.all([
      new Promise((resolve, reject) => {
        serverA.once('error', reject);
        serverA.listen(0, '127.0.0.1', resolve);
      }),
      new Promise((resolve, reject) => {
        serverB.once('error', reject);
        serverB.listen(0, '127.0.0.1', resolve);
      }),
    ]);

    urlA = `http://127.0.0.1:${serverA.address().port}`;
    urlB = `http://127.0.0.1:${serverB.address().port}`;
  });

  after(async () => {
    await Promise.all([
      new Promise((resolve) => serverA.close(resolve)),
      new Promise((resolve) => serverB.close(resolve)),
    ]);

    repositoryA.close();
    repositoryB.close();

    rmSync(directory, { recursive: true, force: true });
  });

  it('shares login limits between separate server instances', async () => {
    const first = await fetch(`${urlA}/api/auth/login`, {
      method: 'POST',
    });

    assert.equal(first.status, 200);

    const second = await fetch(`${urlB}/api/auth/login`, {
      method: 'POST',
    });

    assert.equal(second.status, 429);
    assert.equal(
      (await second.json()).error.code,
      'TOO_MANY_REQUESTS',
    );
  });

  it('shares check-in limits separately from login limits', async () => {
    const first = await fetch(`${urlB}/api/checkin`, {
      method: 'POST',
    });

    assert.equal(first.status, 200);

    const second = await fetch(`${urlA}/api/checkin`, {
      method: 'POST',
    });

    assert.equal(second.status, 429);
    assert.equal(
      (await second.json()).error.code,
      'TOO_MANY_REQUESTS',
    );
  });
});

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

  try {
    await run({ base });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('Build 9: GET /api/health returns ok status and uptime', async () => {
  await withApp(async ({ base }) => {
    const res = await fetch(`${base}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(typeof body.uptimeSeconds, 'number');
    assert.equal(typeof body.timestamp, 'string');
  });
});

test('Build 9: responses include production security headers', async () => {
  await withApp(async ({ base }) => {
    const res = await fetch(`${base}/api/health`);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  });
});
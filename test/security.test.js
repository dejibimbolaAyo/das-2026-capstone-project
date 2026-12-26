import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/http/app.js';
import { createRateLimiter } from '../src/lib/rateLimit.js';
import { AuthService } from '../src/services/authService.js';
import { MemoryRepository } from '../src/repositories/memory.js';

const servers = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) =>
    new Promise((resolve) => server.close(resolve))));
});

test('serves security headers including a CSP without inline scripts', async () => {
  const server = createApp();
  servers.push(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/health`);

  assert.match(response.headers.get('content-security-policy'), /script-src 'self'/);
  assert.doesNotMatch(response.headers.get('content-security-policy'), /unsafe-inline/);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
});

test('limits repeated attempts by client IP without blocking other clients', () => {
  const limit = createRateLimiter({ limit: 2, windowMs: 60_000 });
  const firstIp = { socket: { remoteAddress: '192.0.2.1' } };
  const secondIp = { socket: { remoteAddress: '192.0.2.2' } };

  limit(firstIp);
  limit(firstIp);
  assert.throws(() => limit(firstIp), { code: 'RATE_LIMITED' });
  assert.doesNotThrow(() => limit(secondIp));
});

test('public signup cannot grant staff access', async () => {
  const authService = new AuthService(new MemoryRepository());
  await assert.rejects(
    authService.register('self-appointed-staff@example.test', 'a-correct-password', 'staff'),
    { code: 'VALIDATION' },
  );
});

test('applies login and check-in limits before parsing request bodies', async () => {
  const server = createApp();
  servers.push(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const attempt = async (path) => fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{',
  });
  let loginResponses;
  for (let index = 0; index < 11; index += 1) {
    loginResponses = await attempt('/api/auth/login');
  }
  assert.equal(loginResponses.status, 429);
  assert.equal((await loginResponses.json()).error.code, 'RATE_LIMITED');

  let checkinResponse;
  for (let index = 0; index < 31; index += 1) {
    checkinResponse = await attempt('/api/checkin');
  }
  assert.equal(checkinResponse.status, 429);
  assert.equal((await checkinResponse.json()).error.code, 'RATE_LIMITED');
});

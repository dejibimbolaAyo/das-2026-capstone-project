import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../src/http/app.js';
import { DomainError } from '../src/domain/errors.js';

const silent = { error() {} };

let server;
let base;
let tempRoot;
let publicDir;
let secretFile;
let symlinkWorks = true;

before(async () => {
  // A throw-away project: a public/ folder, and a secret file OUTSIDE it.
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ticketing-'));
  publicDir = path.join(tempRoot, 'public');
  secretFile = path.join(tempRoot, 'secret.txt');
  fs.mkdirSync(path.join(publicDir, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(publicDir, 'index.html'), '<h1>Home</h1>');
  fs.writeFileSync(path.join(publicDir, 'style.css'), 'body{}');
  fs.writeFileSync(path.join(publicDir, 'docs', 'index.html'), '<h1>Docs</h1>');
  fs.writeFileSync(secretFile, 'TOP-SECRET');
  try {
    fs.symlinkSync(secretFile, path.join(publicDir, 'sneaky.txt'));
  } catch {
    symlinkWorks = false;
  }

  server = createServer({
    publicDir,
    logger: silent,
    routes(router) {
      router.post('/api/echo', ({ body }) => ({ status: 201, body: { received: body ?? null } }));
      router.get('/api/events/:id', ({ params }) => ({ body: { id: params.id } }));
      router.get('/api/domain-error', () => {
        throw new DomainError('SOLD_OUT', 'Only 1 ticket(s) left');
      });
      router.get('/api/boom', () => {
        throw new Error('database password is hunter2');
      });
      router.get('/api/empty', () => undefined);
    },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

// Sends a path exactly as written (fetch would tidy up "/../").
function raw(method, rawPath, { body, headers } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port: server.address().port, method, path: rawPath, headers },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString() }));
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

// ---- /health ----

test('GET /health answers {"status":"ok"} as JSON', async () => {
  const res = await fetch(`${base}/health`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /application\/json/);
  assert.deepEqual(await res.json(), { status: 'ok' });
});

test('HEAD /health answers with headers and no body', async () => {
  const res = await raw('HEAD', '/health');
  assert.equal(res.status, 200);
  assert.equal(res.text, '');
});

test('POST /health is 405 and says which methods are allowed', async () => {
  const res = await fetch(`${base}/health`, { method: 'POST' });
  assert.equal(res.status, 405);
  assert.equal(res.headers.get('allow'), 'GET, HEAD');
  assert.equal((await res.json()).error.code, 'METHOD_NOT_ALLOWED');
});

// ---- errors always have one shape ----

test('an unknown /api path is a JSON 404 with the standard error shape', async () => {
  const res = await fetch(`${base}/api/nothing-here`);
  assert.equal(res.status, 404);
  assert.match(res.headers.get('content-type'), /application\/json/);
  const body = await res.json();
  assert.deepEqual(Object.keys(body), ['error']);
  assert.deepEqual(Object.keys(body.error).sort(), ['code', 'message']);
  assert.equal(body.error.code, 'NOT_FOUND');
});

test('bad JSON is a JSON 400', async () => {
  const res = await fetch(`${base}/api/echo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"title": ',
  });
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: { code: 'BAD_JSON', message: 'Request body is not valid JSON' } });
});

test('good JSON reaches the handler', async () => {
  const res = await fetch(`${base}/api/echo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Jazz' }),
  });
  assert.equal(res.status, 201);
  assert.deepEqual(await res.json(), { received: { title: 'Jazz' } });
});

test('a body that is too large is refused with 413', async () => {
  const res = await fetch(`${base}/api/echo`, { method: 'POST', body: JSON.stringify({ x: 'a'.repeat(1024 * 1024 + 10) }) });
  assert.equal(res.status, 413);
  assert.equal((await res.json()).error.code, 'PAYLOAD_TOO_LARGE');
});

test('route params reach the handler', async () => {
  const res = await fetch(`${base}/api/events/abc123`);
  assert.deepEqual(await res.json(), { id: 'abc123' });
});

test('a DomainError becomes the right status and the standard shape', async () => {
  const res = await fetch(`${base}/api/domain-error`);
  assert.equal(res.status, 409);
  assert.deepEqual(await res.json(), { error: { code: 'SOLD_OUT', message: 'Only 1 ticket(s) left' } });
});

test('a crash gives a generic 500 and never leaks a stack trace or the real message', async () => {
  const res = await fetch(`${base}/api/boom`);
  const text = await res.text();
  assert.equal(res.status, 500);
  assert.deepEqual(JSON.parse(text), { error: { code: 'INTERNAL', message: 'Something went wrong' } });
  assert.doesNotMatch(text, /hunter2|at .*\.js|stack|Error:/);
});

test('a handler with nothing to return gives 204', async () => {
  const res = await fetch(`${base}/api/empty`);
  assert.equal(res.status, 204);
});

// ---- static files ----

test('the home page is served from public/', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.equal(await res.text(), '<h1>Home</h1>');
});

test('files get the right content type, and a folder serves its index.html', async () => {
  const css = await fetch(`${base}/style.css`);
  assert.match(css.headers.get('content-type'), /text\/css/);
  assert.equal(await (await fetch(`${base}/docs/`)).text(), '<h1>Docs</h1>');
});

test('a missing file is a JSON 404', async () => {
  const res = await fetch(`${base}/missing.html`);
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error.code, 'NOT_FOUND');
});

test('a path can never escape the public folder', async () => {
  const attacks = [
    '/../secret.txt',
    '/../../secret.txt',
    '/%2e%2e/secret.txt',
    '/..%2fsecret.txt',
    '/docs/../../secret.txt',
    '/%2e%2e%2f%2e%2e%2fetc/passwd',
    '//..//secret.txt',
  ];
  for (const attack of attacks) {
    const res = await raw('GET', attack);
    assert.notEqual(res.status, 200, `${attack} must not be served`);
    assert.doesNotMatch(res.text, /TOP-SECRET/, `${attack} must not leak the secret`);
  }
});

test('a symbolic link that points outside public/ is not followed', { skip: !symlinkWorks }, async () => {
  const res = await raw('GET', '/sneaky.txt');
  assert.equal(res.status, 404);
  assert.doesNotMatch(res.text, /TOP-SECRET/);
});

test('a bad %-encoding or a null byte in the path is a 400', async () => {
  assert.equal((await raw('GET', '/%E0%A4%A')).status, 400);
  assert.equal((await raw('GET', '/index.html%00.png')).status, 400);
});

test('only GET and HEAD are allowed on static files', async () => {
  const res = await fetch(`${base}/index.html`, { method: 'DELETE' });
  assert.equal(res.status, 405);
  assert.equal(res.headers.get('allow'), 'GET, HEAD');
});

test('a missing public folder is a JSON 404, not a crash', async () => {
  const lonely = createServer({ publicDir: path.join(tempRoot, 'does-not-exist'), logger: silent });
  await new Promise((resolve) => lonely.listen(0, '127.0.0.1', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${lonely.address().port}/`);
    assert.equal(res.status, 404);
  } finally {
    lonely.closeAllConnections();
    await new Promise((resolve) => lonely.close(resolve));
  }
});
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAppServer } from '../src/http/app.js';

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
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  });

  it('answers a real GET /health request with JSON', async () => {
    const response = await fetch(`${baseUrl}/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok' });
    assert.match(response.headers.get('content-security-policy'), /script-src 'self'/);
    assert.doesNotMatch(response.headers.get('content-security-policy'), /script-src[^;]*'unsafe-inline'/);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  });

  it('uses the shared JSON error shape for an unknown API route', async () => {
    const response = await fetch(`${baseUrl}/api/missing`);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), {
      error: { code: 'NOT_FOUND', message: 'API route not found' },
    });
  });

  describe('HTTP app with a production frontend', () => {
    let baseUrl;
    let server;
    let temporaryDirectory;

    before(async () => {
      temporaryDirectory = await mkdtemp(join(tmpdir(), 'ticketing-http-'));
      const frontendDirectory = join(temporaryDirectory, 'dist');
      const uploadsDirectory = join(temporaryDirectory, 'uploads');
      await mkdir(frontendDirectory);
      await mkdir(uploadsDirectory);
      await writeFile(join(frontendDirectory, 'index.html'), '<main>React app</main>');
      await writeFile(join(uploadsDirectory, 'cover.png'), 'cover');
      server = createAppServer({
        frontendDirectory,
        uploadsDirectory,
        publicDirectory: join(temporaryDirectory, 'public'),
      });
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
      });
      baseUrl = `http://127.0.0.1:${server.address().port}`;
    });

    after(async () => {
      await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
      await rm(temporaryDirectory, { recursive: true, force: true });
    });

    it('serves the React app for the root and client-side routes', async () => {
      for (const path of ['/', '/organizer']) {
        const response = await fetch(`${baseUrl}${path}`);
        assert.equal(response.status, 200);
        assert.equal(await response.text(), '<main>React app</main>');
      }
    });

    it('serves uploaded event images from the configured directory', async () => {
      const response = await fetch(`${baseUrl}/uploads/events/cover.png`);
      assert.equal(response.status, 200);
      assert.equal(await response.text(), 'cover');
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

  it('serves an extensionless path as its .html page', async () => {
    const response = await fetch(`${baseUrl}/docs`);
    assert.equal(response.status, 200);
    const page = await response.text();
    assert.match(page, /<script src="\/js\/docs\.js"><\/script>/);
    assert.doesNotMatch(page, /<script>\s*[\s\S]*?<\/script>/);
  });

  it('does not serve files outside public', async () => {
    const response = await fetch(`${baseUrl}/%2e%2e%2fREADME.md`);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), {
      error: { code: 'NOT_FOUND', message: 'File not found' },
    });
  });
});

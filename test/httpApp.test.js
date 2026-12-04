
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import { createAppServer } from '../src/http/app.js';

// Resolve the React production build directory.
// The React tests use this directory to verify that the server
// correctly serves the built frontend.
const REACT_BUILD_DIRECTORY = fileURLToPath(
  new URL('../event-ui/dist/', import.meta.url),
);

describe('HTTP app', () => {
  // Create the default server, which serves files from the public directory.
  const server = createAppServer();
  let baseUrl;

  // Start the server on an available port before running the tests.
  before(async () => {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });

    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  // Close the server after all tests in this group finish.
  after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  it('answers a real GET /health request with JSON', async () => {
    const response = await fetch(`${baseUrl}/health`);

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok' });
  });

  it('uses the shared JSON error shape for an unknown API route', async () => {
    const response = await fetch(`${baseUrl}/api/missing`);

    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), {
      error: { code: 'NOT_FOUND', message: 'API route not found' },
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
    assert.match(await response.text(), /createApiReference/);
  });

  it('does not serve files outside public', async () => {
    const response = await fetch(`${baseUrl}/%2e%2e%2fREADME.md`);

    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), {
      error: { code: 'NOT_FOUND', message: 'File not found' },
    });
  });
});

describe('React SPA fallback', () => {
  // Create a separate server that serves the React production build.
  // SPA fallback allows React Router URLs to load the same index.html.
  const server = createAppServer({
    publicDirectory: REACT_BUILD_DIRECTORY,
    spaFallback: true,
  });

  let baseUrl;

  // Start the React frontend test server on an available port.
  before(async () => {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });

    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  // Close the React frontend test server when its tests finish.
  after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });


  it('serves the React homepage', async () => {
    const response = await fetch(`${baseUrl}/`);

    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/html/);

    // The production React index.html currently uses this page title.
    assert.match(await response.text(), /Event Tickets/);
  });

  it('serves React for an extensionless event route', async () => {
    // React Router handles this URL in the browser.
    // The server must return index.html instead of a 404 response.
    const response = await fetch(`${baseUrl}/events/evt-lagos-tech`);

    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/html/);

    // Confirm that the event URL receives the React application entry page.
    assert.match(await response.text(), /Event Tickets/);
  });


  it('returns 404 for a missing JavaScript asset', async () => {
    // Missing assets must remain 404 responses.
    // They must not receive the React index.html fallback.
    const response = await fetch(`${baseUrl}/assets/missing.js`);

    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), {
      error: { code: 'NOT_FOUND', message: 'File not found' },
    });
  });

  it('keeps unknown API routes as JSON 404 responses', async () => {
    // API requests must never be handled by the React SPA fallback.
    const response = await fetch(`${baseUrl}/api/missing`);

    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), {
      error: { code: 'NOT_FOUND', message: 'API route not found' },
    });
  });
});

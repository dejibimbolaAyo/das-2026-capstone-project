
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRouter } from '../src/http/router.js';

describe('HTTP router', () => {
  it('matches a method and path', () => {
    const router = createRouter();
    const handler = () => 'hello';

    router.add('GET', '/events', handler);

    assert.equal(router.match('GET', '/events').handler, handler);
  });

  it('extracts URL parameters', () => {
    const router = createRouter();
    const handler = () => 'event';

    router.add('GET', '/events/:id', handler);

    const result = router.match('GET', '/events/123');

    assert.equal(result.handler, handler);
    assert.deepEqual(result.params, { id: '123' });
  });

  it('does not match the wrong HTTP method', () => {
    const router = createRouter();

    router.add('GET', '/events', () => 'hello');

    assert.equal(router.match('POST', '/events'), null);
  });

  it('does not match a different path', () => {
    const router = createRouter();

    router.add('GET', '/events', () => 'hello');

    assert.equal(router.match('GET', '/bookings'), null);
  });
});

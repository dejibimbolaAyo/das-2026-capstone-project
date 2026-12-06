import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRouter } from '../src/http/router.js';

const handler = () => {};

test('matches a method and an exact path', () => {
  const router = createRouter();
  router.get('/health', handler);
  const found = router.match('GET', '/health');
  assert.equal(found.type, 'match');
  assert.equal(found.handler, handler);
  assert.deepEqual(found.params, {});
});

test('captures :params', () => {
  const router = createRouter();
  router.get('/api/events/:eventId/tiers/:tierId', handler);
  const found = router.match('GET', '/api/events/e1/tiers/t9');
  assert.deepEqual(found.params, { eventId: 'e1', tierId: 't9' });
});

test('decodes %-encoded params', () => {
  const router = createRouter();
  router.get('/api/events/:id', handler);
  assert.equal(router.match('GET', '/api/events/Jazz%20Night').params.id, 'Jazz Night');
});

test('a broken %-encoding never matches', () => {
  const router = createRouter();
  router.get('/api/events/:id', handler);
  assert.equal(router.match('GET', '/api/events/%E0%A4%A').type, 'none');
});

test('an unknown path is "none"', () => {
  const router = createRouter();
  router.get('/health', handler);
  assert.equal(router.match('GET', '/nope').type, 'none');
  assert.equal(router.match('GET', '/health/extra').type, 'none');
});

test('the right path with the wrong method lists the allowed methods', () => {
  const router = createRouter();
  router.get('/api/events', handler);
  router.post('/api/events', handler);
  const found = router.match('DELETE', '/api/events');
  assert.equal(found.type, 'method_not_allowed');
  assert.deepEqual(found.allowed, ['GET', 'HEAD', 'POST']);
});

test('method names are not case sensitive', () => {
  const router = createRouter();
  router.add('get', '/health', handler);
  assert.equal(router.match('get', '/health').type, 'match');
  assert.equal(router.match('GET', '/health').type, 'match');
});

test('HEAD is answered by the GET route', () => {
  const router = createRouter();
  router.get('/health', handler);
  assert.equal(router.match('HEAD', '/health').type, 'match');
});

test('a trailing slash and the root path work', () => {
  const router = createRouter();
  router.get('/health', handler);
  router.get('/', handler);
  assert.equal(router.match('GET', '/health/').type, 'match');
  assert.equal(router.match('GET', '/').type, 'match');
});

test('the first route registered wins', () => {
  const router = createRouter();
  const first = () => 'first';
  router.get('/api/events/new', first);
  router.get('/api/events/:id', () => 'second');
  assert.equal(router.match('GET', '/api/events/new').handler, first);
  assert.equal(router.match('GET', '/api/events/abc').params.id, 'abc');
});

test('bad routes are refused when they are added', () => {
  const router = createRouter();
  assert.throws(() => router.get('health', handler), TypeError);
  assert.throws(() => router.get('/a/:', handler), TypeError);
  assert.throws(() => router.get('/a', 'not a function'), TypeError);
});
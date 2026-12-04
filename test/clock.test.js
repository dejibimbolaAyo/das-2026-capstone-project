import test from 'node:test';
import assert from 'node:assert/strict';

import { createClock, systemClock } from '../src/lib/clock.js';

test('clock returns the configured time', () => {
  const clock = createClock('2026-12-01T12:00:00.000Z');

  assert.equal(clock.now().toISOString(), '2026-12-01T12:00:00.000Z');
});

test('clock can advance time', () => {
  const clock = createClock('2026-12-01T12:00:00.000Z');

  clock.advance(60 * 60 * 1000);

  assert.equal(clock.now().toISOString(), '2026-12-01T13:00:00.000Z');
});

test('clock can be set to a new time', () => {
  const clock = createClock('2026-12-01T12:00:00.000Z');

  clock.set('2026-12-05T09:00:00.000Z');

  assert.equal(clock.now().toISOString(), '2026-12-05T09:00:00.000Z');
});

test('clock returns a separate Date instance', () => {
  const clock = createClock('2026-12-01T12:00:00.000Z');
  const returnedDate = clock.now();

  returnedDate.setFullYear(2030);

  assert.equal(clock.now().getUTCFullYear(), 2026);
});

test('system clock returns a valid current date', () => {
  assert.ok(systemClock.now() instanceof Date);
  assert.ok(Number.isFinite(systemClock.now().getTime()));
});
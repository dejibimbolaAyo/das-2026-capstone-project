import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { loadConfig, DEFAULT_PORT } from '../src/config.js';

test('the port defaults to 3000', () => {
  assert.equal(DEFAULT_PORT, 3000);
  assert.equal(loadConfig({}).port, 3000);
  assert.equal(loadConfig({ PORT: '' }).port, 3000);
});

test('the port comes from the PORT environment variable', () => {
  assert.equal(loadConfig({ PORT: '8080' }).port, 8080);
  assert.equal(loadConfig({ PORT: '0' }).port, 0);
});

test('a bad PORT is refused with a clear message', () => {
  for (const bad of ['abc', '-1', '3000.5', '70000', ' 80']) {
    assert.throws(() => loadConfig({ PORT: bad }), /PORT must be/);
  }
});

test('the public folder is the public/ folder of the project', () => {
  const { publicDir } = loadConfig({});
  assert.equal(path.basename(publicDir), 'public');
  assert.ok(path.isAbsolute(publicDir));
});

test('the config cannot be changed', () => {
  const config = loadConfig({});
  assert.throws(() => {
    'use strict';
    config.port = 1;
  }, TypeError);
});

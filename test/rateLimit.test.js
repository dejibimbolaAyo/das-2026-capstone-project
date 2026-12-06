import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimiter } from '../src/lib/rateLimit.js';
import { createManualClock, MINUTE_MS } from './support/world.js';

function setUp(options = { limit: 3, windowMs: MINUTE_MS }) {
  const clock = createManualClock('2026-06-01T12:00:00.000Z');
  return { clock, limiter: createRateLimiter({ ...options, clock }) };
}

describe('rate limiter', () => {
  it('allows the limit and then refuses with RATE_LIMITED and the seconds to wait', () => {
    const { limiter } = setUp();
    for (let i = 0; i < 3; i += 1) limiter.consume('10.0.0.1');

    assert.throws(() => limiter.consume('10.0.0.1'), (error) => {
      assert.equal(error.code, 'RATE_LIMITED');
      assert.equal(error.details.retryAfterSeconds, 60);
      return true;
    });
  });

  it('counts each client separately', () => {
    const { limiter } = setUp();
    for (let i = 0; i < 3; i += 1) limiter.consume('10.0.0.1');

    assert.doesNotThrow(() => limiter.consume('10.0.0.2'));
  });

  it('says how long is left as the window runs down', () => {
    const { clock, limiter } = setUp();
    for (let i = 0; i < 3; i += 1) limiter.consume('a');
    clock.advance(45_000);

    assert.throws(() => limiter.consume('a'), (error) => error.details.retryAfterSeconds === 15);
  });

  it('allows attempts again once the window has passed', () => {
    const { clock, limiter } = setUp();
    for (let i = 0; i < 3; i += 1) limiter.consume('a');
    clock.advance(MINUTE_MS);

    assert.doesNotThrow(() => limiter.consume('a'));
  });

  it('keeps working after many different clients have come and gone', () => {
    const { clock, limiter } = setUp();
    for (let i = 0; i < 1500; i += 1) limiter.consume(`client-${i}`);
    clock.advance(MINUTE_MS);

    assert.doesNotThrow(() => limiter.consume('client-0'));
    assert.doesNotThrow(() => limiter.consume('a-new-client'));
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from '../src/lib/password.js';
import { signToken, verifyToken } from '../src/lib/token.js';

const SECRET = 'test-secret-that-is-at-least-32-characters-long';

describe('Password security', () => {
  it('hashes passwords with different random salts', async () => {
    const first = await hashPassword('password123');
    const second = await hashPassword('password123');

    assert.notEqual(first, second);
  });

  it('verifies the correct password', async () => {
    const hash = await hashPassword('password123');
    assert.equal(await verifyPassword('password123', hash), true);
  });

  it('rejects an incorrect password', async () => {
    const hash = await hashPassword('password123');
    assert.equal(await verifyPassword('wrongpassword', hash), false);
  });

  it('rejects passwords shorter than eight characters', async () => {
    await assert.rejects(() => hashPassword('short'), TypeError);
  });
});

describe('Token security', () => {
  it('signs and verifies a valid token', () => {
    const token = signToken(
      { userId: 'user-1', role: 'attendee' },
      { secret: SECRET }
    );

    const payload = verifyToken(token, { secret: SECRET });

    assert.equal(payload.userId, 'user-1');
    assert.equal(payload.role, 'attendee');
  });

  it('rejects an expired token', () => {
    const token = signToken(
      { userId: 'user-1' },
      { secret: SECRET, now: 1000000, expiresIn: 60 }
    );

    assert.throws(
      () => verifyToken(token, { secret: SECRET, now: 2000000 }),
      { code: 'UNAUTHENTICATED' }
    );
  });

  it('rejects a token signed with another secret', () => {
    const token = signToken(
      { userId: 'user-1' },
      { secret: SECRET }
    );

    assert.throws(
      () => verifyToken(token, {
        secret: 'another-secret-that-is-at-least-32-characters'
      }),
      { code: 'UNAUTHENTICATED' }
    );
  });

  it('rejects a malformed token', () => {
    assert.throws(
      () => verifyToken('not-a-valid-token', { secret: SECRET }),
      { code: 'UNAUTHENTICATED' }
    );
  });
});

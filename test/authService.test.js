import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { createMemoryRepository } from '../src/repositories/memory.js';
import { createAuthService } from '../src/services/authService.js';
import { verifyToken } from '../src/lib/token.js';

const TOKEN_SECRET = 'test-secret-that-is-at-least-32-characters-long';

describe('Authentication service', () => {
  it('signs up a new attendee and stores only a password hash', async () => {
    const repository = createMemoryRepository();
    const auth = createAuthService({ repository, tokenSecret: TOKEN_SECRET });

    const result = await auth.signup({
      name: 'Test Attendee',
      email: 'ATTENDEE@example.com',
      password: 'password123',
    });

    assert.equal(result.user.email, 'attendee@example.com');
    assert.equal(result.user.role, 'attendee');
    assert.equal(result.user.name, 'Test Attendee');
    assert.ok(result.user.id);
    assert.ok(result.token);
    assert.equal('password' in result.user, false);
    assert.equal('passwordHash' in result.user, false);

    const stored = await repository.findUserByEmail('attendee@example.com');

    assert.ok(stored.passwordHash);
    assert.notEqual(stored.passwordHash, 'password123');
    assert.equal('password' in stored, false);
  });

  it('creates a token containing the user ID and role', async () => {
    const repository = createMemoryRepository();
    const auth = createAuthService({ repository, tokenSecret: TOKEN_SECRET });

    const result = await auth.signup({
      email: 'organizer@example.com',
      password: 'password123',
      role: 'organizer',
    });

    const payload = verifyToken(result.token, { secret: TOKEN_SECRET });

    assert.equal(payload.userId, result.user.id);
    assert.equal(payload.role, 'organizer');
  });

  it('rejects duplicate email addresses', async () => {
    const repository = createMemoryRepository();
    const auth = createAuthService({ repository, tokenSecret: TOKEN_SECRET });

    await auth.signup({
      email: 'same@example.com',
      password: 'password123',
    });

    await assert.rejects(
      auth.signup({
        email: 'SAME@example.com',
        password: 'password456',
      }),
      (error) => error.code === 'EMAIL_TAKEN',
    );
  });

  it('rejects passwords shorter than eight characters', async () => {
    const repository = createMemoryRepository();
    const auth = createAuthService({ repository, tokenSecret: TOKEN_SECRET });

    await assert.rejects(
      auth.signup({
        email: 'short@example.com',
        password: '1234567',
      }),
      (error) => error.code === 'VALIDATION',
    );
  });

  it('rejects unsupported signup roles', async () => {
    const repository = createMemoryRepository();
    const auth = createAuthService({ repository, tokenSecret: TOKEN_SECRET });

    await assert.rejects(
      auth.signup({
        email: 'invalid-role@example.com',
        password: 'password123',
        role: 'superadmin',
      }),
      (error) => error.code === 'VALIDATION',
    );
  });

  it('logs in with the correct email and password', async () => {
    const repository = createMemoryRepository();
    const auth = createAuthService({ repository, tokenSecret: TOKEN_SECRET });

    const signup = await auth.signup({
      email: 'login@example.com',
      password: 'password123',
    });

    const result = await auth.login({
      email: 'LOGIN@example.com',
      password: 'password123',
    });

    assert.equal(result.user.id, signup.user.id);
    assert.equal(result.user.email, 'login@example.com');
    assert.ok(result.token);
  });

  it('uses the same error code and message for unknown email and wrong password', async () => {
    const repository = createMemoryRepository();
    const auth = createAuthService({ repository, tokenSecret: TOKEN_SECRET });

    await auth.signup({
      email: 'known@example.com',
      password: 'password123',
    });

    let wrongPasswordError;
    let unknownEmailError;

    try {
      await auth.login({
        email: 'known@example.com',
        password: 'incorrect123',
      });
    } catch (error) {
      wrongPasswordError = error;
    }

    try {
      await auth.login({
        email: 'unknown@example.com',
        password: 'incorrect123',
      });
    } catch (error) {
      unknownEmailError = error;
    }

    assert.ok(wrongPasswordError);
    assert.ok(unknownEmailError);
    assert.equal(wrongPasswordError.code, 'INVALID_CREDENTIALS');
    assert.equal(unknownEmailError.code, 'INVALID_CREDENTIALS');
    assert.equal(wrongPasswordError.message, unknownEmailError.message);
  });

  it('returns the authenticated user without exposing the password hash', async () => {
    const repository = createMemoryRepository();
    const auth = createAuthService({ repository, tokenSecret: TOKEN_SECRET });

    const signup = await auth.signup({
      name: 'My Test User',
      email: 'profile@example.com',
      password: 'password123',
    });

    const profile = await auth.getMe(signup.user.id);

    assert.deepEqual(profile, signup.user);
    assert.equal('passwordHash' in profile, false);
  });

  it('rejects a user ID that does not exist', async () => {
    const repository = createMemoryRepository();
    const auth = createAuthService({ repository, tokenSecret: TOKEN_SECRET });

    await assert.rejects(
      auth.getMe('nonexistent-user'),
      (error) => error.code === 'UNAUTHENTICATED',
    );
  });
});

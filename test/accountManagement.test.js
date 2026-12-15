import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { createGuards } from '../src/http/guards.js';
import { createAuthService } from '../src/services/authService.js';
import { hashPassword } from '../src/lib/password.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';

const SECRET = 'account-management-test-secret';

const repositories = {
  memory: () => createMemoryRepository(),
  sqlite: (directory) =>
    createSqliteRepository({ path: join(directory, 'accounts-test.db') }),
};

for (const [name, makeRepository] of Object.entries(repositories)) {
  describe(`account management (${name} repository)`, () => {
    it('lists managed accounts, restricts status changes, and blocks inactive sessions', async () => {
      const directory = mkdtempSync(join(tmpdir(), 'ticketing-accounts-'));
      const repository = makeRepository(directory);

      try {
        const passwordHash = await hashPassword('test-password-123');

        for (const user of [
          {
            id: 'organizer-1',
            name: 'Test Organizer',
            email: 'organizer@test.example',
            role: 'organizer',
            passwordHash,
          },
          {
            id: 'staff-1',
            name: 'Test Staff',
            email: 'staff@test.example',
            role: 'staff',
            passwordHash,
          },
          {
            id: 'attendee-1',
            name: 'Test Attendee',
            email: 'attendee@test.example',
            role: 'attendee',
            passwordHash,
          },
        ]) {
          await repository.insertUser(user);
        }

        // Only organizer and staff accounts appear in the managed list.
        const managedUsers = await repository.listManagedUsers();

        assert.deepEqual(
          managedUsers.map(({ email, role, isActive }) => ({
            email,
            role,
            isActive,
          })),
          [
            {
              email: 'organizer@test.example',
              role: 'organizer',
              isActive: true,
            },
            {
              email: 'staff@test.example',
              role: 'staff',
              isActive: true,
            },
          ],
        );

        // Attendee accounts cannot be deactivated through this method.
        assert.equal(
          await repository.setUserActive('attendee-1', false),
          null,
        );

        // Unknown accounts cannot be changed either.
        assert.equal(
          await repository.setUserActive('missing-user', false),
          null,
        );

        const auth = createAuthService({
          repository,
          authSecret: SECRET,
        });

        const guards = createGuards({
          authSecret: SECRET,
          repository,
        });

        // Log in and retain a valid session before deactivation.
        const session = await auth.login({
          email: 'organizer@test.example',
          password: 'test-password-123',
        });

        assert.ok(session.token);

        // Deactivate the organizer.
        const deactivated = await repository.setUserActive(
          'organizer-1',
          false,
        );

        assert.equal(deactivated.isActive, false);

        // Inactive accounts cannot log in.
        await assert.rejects(
          auth.login({
            email: 'organizer@test.example',
            password: 'test-password-123',
          }),
          (error) => error.code === 'INVALID_CREDENTIALS',
        );

        // The existing session is rejected by the request guard.
        await assert.rejects(
          guards.requireUser({
            headers: {
              authorization: `Bearer ${session.token}`,
            },
          }),
          (error) => error.code === 'UNAUTHENTICATED',
        );

        // The account's own identity lookup is also rejected.
        await assert.rejects(
          auth.me('organizer-1'),
          (error) => error.code === 'UNAUTHENTICATED',
        );

        // Reactivation restores access.
        const reactivated = await repository.setUserActive(
          'organizer-1',
          true,
        );

        assert.equal(reactivated.isActive, true);

        const newSession = await auth.login({
          email: 'organizer@test.example',
          password: 'test-password-123',
        });

        assert.ok(newSession.token);

        const authenticatedUser = await guards.requireUser({
          headers: {
            authorization: `Bearer ${newSession.token}`,
          },
        });

        assert.deepEqual(authenticatedUser, {
          id: 'organizer-1',
          role: 'organizer',
        });
      } finally {
        if (name === 'sqlite') {
          repository.close();
        }

        rmSync(directory, { recursive: true, force: true });
      }
    });
  });
}

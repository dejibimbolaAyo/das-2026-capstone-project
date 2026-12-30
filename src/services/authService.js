import { newId } from '../domain/ids.js';
import { DomainError } from '../domain/errors.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { signToken } from '../lib/token.js';

const ALLOWED_ROLES = new Set(['attendee', 'organizer', 'staff']);

function cleanEmail(value) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new DomainError('VALIDATION', 'Email is required');
  }

  const email = value.trim().toLowerCase();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new DomainError('VALIDATION', 'Enter a valid email address');
  }

  return email;
}

function cleanPassword(value) {
  if (typeof value !== 'string' || value.length < 8) {
    throw new DomainError('VALIDATION', 'Password must contain at least 8 characters');
  }

  return value;
}

function publicUser(user) {
  return {
    id: user.id,
    name: user.name ?? null,
    email: user.email,
    role: user.role,
  };
}

export function createAuthService({ repository, tokenSecret }) {
  if (!repository) throw new TypeError('repository is required');

  function issueToken(user) {
    return signToken(
      {
        userId: user.id,
        role: user.role,
      },
      { secret: tokenSecret },
    );
  }

  return {
    async signup(input = {}) {
      const email = cleanEmail(input.email);
      const password = cleanPassword(input.password);

      const role = input.role === undefined ? 'attendee' : input.role;

      if (!ALLOWED_ROLES.has(role)) {
        throw new DomainError('VALIDATION', 'Role must be attendee, organizer or staff');
      }

      const existing = await repository.findUserByEmail(email);

      if (existing) {
        throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
      }

      const passwordHash = await hashPassword(password);

      const user = {
        id: newId(),
        name: typeof input.name === 'string' && input.name.trim()
          ? input.name.trim()
          : null,
        email,
        role,
        passwordHash,
      };

      const created = await repository.insertUser(user);

      if (!created) {
        throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
      }

      return {
        user: publicUser(created),
        token: issueToken(created),
      };
    },

    async login(input = {}) {
      const email = cleanEmail(input.email);

      if (typeof input.password !== 'string') {
        throw new DomainError('INVALID_CREDENTIALS', 'Email or password is incorrect');
      }

      const user = await repository.findUserByEmail(email);

      if (!user || !user.passwordHash ||
          !(await verifyPassword(input.password, user.passwordHash))) {
        throw new DomainError('INVALID_CREDENTIALS', 'Email or password is incorrect');
      }

      return {
        user: publicUser(user),
        token: issueToken(user),
      };
    },

    async getMe(userId) {
      const user = await repository.findUserById(userId);

      if (!user) {
        throw new DomainError('UNAUTHENTICATED', 'A valid login token is required');
      }

      return publicUser(user);
    },
  };
}

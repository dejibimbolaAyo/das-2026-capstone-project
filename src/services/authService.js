
import { randomUUID } from 'node:crypto';
import { DomainError } from '../domain/errors.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { signToken } from '../lib/token.js';

// Register a new user
export async function signup(repository, input) {
  const { email, password, role } = input ?? {};

  if (
    typeof email !== 'string' ||
    !email.trim() ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  ) {
    throw new DomainError('VALIDATION', 'A valid email is required');
  }

  if (typeof password !== 'string' || password.length < 8) {
    throw new DomainError(
      'VALIDATION',
      'Password must be at least 8 characters'
    );
  }

  const allowedRoles = ['attendee', 'organizer', 'staff'];

  if (!allowedRoles.includes(role)) {
    throw new DomainError('VALIDATION', 'A valid role is required');
  }

  const normalizedEmail = email.trim().toLowerCase();
  const existingUser = await repository.getUserByEmail(normalizedEmail);

  if (existingUser) {
    throw new DomainError('EMAIL_TAKEN', 'Email is already registered');
  }

  const user = {
    id: randomUUID(),
    email: normalizedEmail,
    passwordHash: await hashPassword(password),
    role,
    createdAt: new Date().toISOString(),
  };

  await repository.createUser(user);

  const token = signToken({
    id: user.id,
    role: user.role,
  });

  return {
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
    },
    token,
  };
}

// Log in an existing user
export async function login(repository, input) {
  const { email, password } = input ?? {};

  if (
    typeof email !== 'string' ||
    !email.trim() ||
    typeof password !== 'string' ||
    !password
  ) {
    throw new DomainError(
      'VALIDATION',
      'Email and password are required'
    );
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = await repository.getUserByEmail(normalizedEmail);

  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    throw new DomainError(
      'INVALID_CREDENTIALS',
      'Email or password is incorrect'
    );
  }

  const token = signToken({
    id: user.id,
    role: user.role,
  });

  return {
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
    },
    token,
  };
}

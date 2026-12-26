import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { signToken } from '../lib/token.js';

const SIGNUP_ROLES = new Set(['attendee', 'organizer']);
const DUMMY_SALT = '0'.repeat(32);
const DUMMY_HASH = '0'.repeat(128);

function normalizeEmail(email) {
  if (typeof email !== 'string') {
    throw new DomainError('VALIDATION', 'A valid email is required');
  }
  const normalizedEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new DomainError('VALIDATION', 'A valid email is required');
  }
  return normalizedEmail;
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
  };
}

export class AuthService {
  constructor(repository) {
    this.repository = repository;
  }

  async register(email, password, role = 'attendee') {
    const normalizedEmail = normalizeEmail(email);
    if (typeof password !== 'string' || password.length < 8) {
      throw new DomainError('VALIDATION', 'Password must be at least 8 characters');
    }
    if (!SIGNUP_ROLES.has(role)) {
      throw new DomainError('VALIDATION', 'Self-service signup is limited to attendee and organizer accounts');
    }

    const user = {
      id: newId(),
      email: normalizedEmail,
      passwordHash: await hashPassword(password),
      role,
    };
    const savedUser = await this.repository.saveUser(user);
    return {
      user: publicUser(savedUser),
      token: signToken(publicUser(savedUser)),
    };
  }

  async login(email, password) {
    const normalizedEmail = typeof email === 'string'
      ? email.trim().toLowerCase()
      : undefined;
    const user = normalizedEmail
      ? await this.repository.findUserByEmail(normalizedEmail)
      : undefined;

    const [storedSalt, storedHash] = user?.passwordHash?.split(':') ?? [];
    const passwordMatches = await verifyPassword(
      typeof password === 'string' ? password : '',
      storedSalt ?? DUMMY_SALT,
      storedHash ?? DUMMY_HASH,
    );
    if (!user || !passwordMatches) {
      throw new DomainError('INVALID_CREDENTIALS', 'Invalid email or password');
    }

    const safeUser = publicUser(user);
    return {
      user: safeUser,
      token: signToken(safeUser),
    };
  }
}

export default AuthService;

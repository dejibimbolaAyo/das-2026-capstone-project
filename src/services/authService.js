import crypto from 'node:crypto';
import { DomainError } from '../domain/errors.js';
import { hashPassword, verifyPassword, signToken } from '../lib/auth.js';

const VALID_ROLES = new Set(['attendee', 'organizer', 'staff']);

export function createAuthService({ repo }) {
  return {
    async signup({ name, email, password, role = 'attendee' }) {
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanName = String(name || '').trim();
      const cleanRole = String(role || 'attendee').trim().toLowerCase();

      if (!cleanName) throw new DomainError('VALIDATION', 'Name is required');
      if (!cleanEmail || !cleanEmail.includes('@')) throw new DomainError('VALIDATION', 'Valid email is required');
      if (typeof password !== 'string' || password.length < 6) {
        throw new DomainError('VALIDATION', 'Password must be at least 6 characters');
      }
      if (!VALID_ROLES.has(cleanRole)) {
        throw new DomainError('VALIDATION', 'Role must be attendee, organizer, or staff');
      }

      const existing = await repo.getUserByEmail(cleanEmail);
      if (existing) throw new DomainError('CONFLICT', 'An account with this email already exists');

      const user = {
        id: `usr_${crypto.randomBytes(6).toString('hex')}`,
        name: cleanName,
        email: cleanEmail,
        role: cleanRole,
        passwordHash: hashPassword(password),
        createdAt: new Date().toISOString(),
      };
      await repo.saveUser(user);

      const token = signToken({ sub: user.id, email: user.email, name: user.name, role: user.role });
      return {
        token,
        user: { id: user.id, name: user.name, email: user.email, role: user.role },
      };
    },

    async login({ email, password }) {
      const cleanEmail = String(email || '').trim().toLowerCase();
      const user = await repo.getUserByEmail(cleanEmail);
      if (!user || !verifyPassword(String(password || ''), user.passwordHash)) {
        throw new DomainError('UNAUTHENTICATED', 'Invalid email or password');
      }

      const token = signToken({ sub: user.id, email: user.email, name: user.name, role: user.role });
      return {
        token,
        user: { id: user.id, name: user.name, email: user.email, role: user.role },
      };
    },
  };
}
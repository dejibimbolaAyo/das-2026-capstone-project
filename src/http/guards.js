// Build 10: validate the current account on every authenticated request.

import { DomainError } from '../domain/errors.js';
import { verifyToken } from '../lib/token.js';

export function createGuards({ authSecret, repository, now = Date.now }) {
  function bearerToken(request) {
    const header = request.headers.authorization;
    const match = typeof header === 'string' ? /^Bearer\s+(.+)$/i.exec(header) : null;
    return match ? match[1].trim() : null;
  }

  async function optionalUser(request) {
    const token = bearerToken(request);
    if (!token) return null;

    const claims = verifyToken(token, authSecret, { now });

    if (!claims) {
      throw new DomainError('UNAUTHENTICATED', 'Your session is not valid. Log in again.');
    }

    const user = await repository.findUserById(claims.sub);

    if (!user || user.isActive === false) {
      throw new DomainError('UNAUTHENTICATED', 'Your account is inactive or no longer available.');
    }

    // Use the current database role, not the possibly outdated token role.
    return { id: user.id, role: user.role };
  }

  async function requireUser(request) {
    const user = await optionalUser(request);

    if (!user) {
      throw new DomainError('UNAUTHENTICATED', 'Log in first');
    }

    return user;
  }

  async function requireRole(request, ...roles) {
    const user = await requireUser(request);

    if (!roles.includes(user.role)) {
      throw new DomainError('FORBIDDEN', `Only ${roles.join(' or ')} accounts can do that`);
    }

    return user;
  }

  return { optionalUser, requireUser, requireRole };
}
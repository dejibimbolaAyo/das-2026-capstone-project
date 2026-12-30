import { DomainError } from '../domain/errors.js';
import { verifyToken } from '../lib/token.js';

export function requireUser(request, { secret } = {}) {
  const authorization = request?.headers?.authorization;

  if (typeof authorization !== 'string') {
    throw new DomainError('UNAUTHENTICATED', 'A valid login token is required');
  }

  const match = authorization.match(/^Bearer\s+(\S+)$/i);

  if (!match) {
    throw new DomainError('UNAUTHENTICATED', 'A valid login token is required');
  }

  const payload = verifyToken(match[1], { secret });

  if (
    typeof payload.userId !== 'string' ||
    !payload.userId ||
    typeof payload.role !== 'string'
  ) {
    throw new DomainError('UNAUTHENTICATED', 'A valid login token is required');
  }

  return {
    userId: payload.userId,
    role: payload.role,
  };
}

export function requireRole(request, allowedRoles, options = {}) {
  const user = requireUser(request, options);
  const roles = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];

  if (!roles.includes(user.role)) {
    throw new DomainError('FORBIDDEN', 'You do not have permission to perform this action');
  }

  return user;
}

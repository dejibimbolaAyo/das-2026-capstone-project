
import { DomainError } from '../domain/errors.js';
import { verifyToken } from '../lib/token.js';

// Authenticate a user using their Bearer token
export function requireUser(request) {
  const authorization = request.headers.authorization;

  if (!authorization || !authorization.startsWith('Bearer ')) {
    throw new DomainError(
      'UNAUTHENTICATED',
      'A valid Bearer token is required'
    );
  }

  const token = authorization.slice(7);
  const payload = verifyToken(token);

  if (
    !payload ||
    typeof payload.id !== 'string' ||
    !['attendee', 'organizer', 'staff'].includes(payload.role)
  ) {
    throw new DomainError(
      'UNAUTHENTICATED',
      'Token is invalid or expired'
    );
  }

  return payload;
}

// Check the user's role
export function requireRole(user, role) {
  if (user.role !== role) {
    throw new DomainError(
      'FORBIDDEN',
      'You do not have permission to perform this action'
    );
  }
}

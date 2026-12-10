
import { signup, login } from '../services/authService.js';
import { requireUser } from '../http/guards.js';

export function registerAuthRoutes(router, repository) {
  // Signup
  router.post('/api/auth/signup', async ({ body }) => {
    const result = await signup(repository, body);

    return {
      status: 201,
      body: result,
    };
  });

  // Login
  router.post('/api/auth/login', async ({ body }) => {
    const result = await login(repository, body);

    return {
      status: 200,
      body: result,
    };
  });

  // Get the currently logged-in user
  router.get('/api/auth/me', async ({ request }) => {
    const authenticatedUser = requireUser(request);

    const user = await repository.getUserById(authenticatedUser.id);

    if (!user) {
      const { DomainError } = await import('../domain/errors.js');
      throw new DomainError('UNAUTHENTICATED', 'User account not found');
    }

    return {
      status: 200,
      body: { user },
    };
  });
}

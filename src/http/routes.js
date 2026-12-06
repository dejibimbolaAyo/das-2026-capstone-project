import { DomainError } from '../domain/errors.js';
import { verifyToken } from '../lib/auth.js';

function authFrom(req, { required = true, roles = null } = {}) {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.trim() !== '') {
    if (!authHeader.startsWith('Bearer ')) {
      throw new DomainError('UNAUTHENTICATED', 'Authorization header must use Bearer token');
    }
    const token = authHeader.slice(7).trim();
    const payload = verifyToken(token);
    if (!payload) {
      throw new DomainError('UNAUTHENTICATED', 'Invalid or expired token');
    }
    if (roles && !roles.includes(payload.role)) {
      throw new DomainError('FORBIDDEN', `Requires role: ${roles.join(' or ')}`);
    }
    return { id: payload.sub, email: payload.email, name: payload.name, role: payload.role };
  }

  // Fallback for Build 4/5 tests using x-user-id
  const raw = req.headers['x-user-id'];
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (value === '') {
    if (!required) return undefined;
    throw new DomainError('UNAUTHENTICATED', 'Authentication required');
  }
  if (value.length > 100) throw new DomainError('VALIDATION', 'x-user-id is too long');
  return { id: value, role: null };
}

function asObject(body) {
  if (body === undefined) return {};
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new DomainError('VALIDATION', 'The request body must be a JSON object');
  }
  return body;
}

export function registerRoutes(router, { authService, eventService, bookingService }) {
  // ---- auth ----
  router.post('/api/auth/signup', async ({ body }) => ({
    status: 201,
    body: await authService.signup(asObject(body)),
  }));

  router.post('/api/auth/login', async ({ body }) => ({
    body: await authService.login(asObject(body)),
  }));

  router.get('/api/auth/me', async ({ req }) => ({
    body: { user: authFrom(req) },
  }));

  // ---- events ----
  router.post('/api/events', async ({ req, body }) => {
    const user = authFrom(req, { roles: ['organizer'] });
    return { status: 201, body: await eventService.createEvent(user.id, asObject(body)) };
  });

  router.get('/api/events', async ({ query }) => ({
    body: { events: await eventService.listEvents(Object.fromEntries(query)) },
  }));

  router.get('/api/events/:id', async ({ req, params }) => {
    const user = authFrom(req, { required: false });
    return { body: await eventService.getEvent(params.id, user?.id) };
  });

  router.post('/api/events/:id/tiers', async ({ req, params, body }) => {
    const user = authFrom(req, { roles: ['organizer'] });
    return { status: 201, body: await eventService.addTier(user.id, params.id, asObject(body)) };
  });

  router.post('/api/events/:id/publish', async ({ req, params }) => {
    const user = authFrom(req, { roles: ['organizer'] });
    return { body: await eventService.publishEvent(user.id, params.id) };
  });

  router.post('/api/events/:id/unpublish', async ({ req, params }) => {
    const user = authFrom(req, { roles: ['organizer'] });
    return { body: await eventService.unpublishEvent(user.id, params.id) };
  });

  // ---- bookings ----
  router.get('/api/bookings', async ({ req }) => {
    const user = authFrom(req);
    return { body: { bookings: await bookingService.listMyBookings(user.id) } };
  });

  router.post('/api/bookings', async ({ req, body }) => {
    const user = authFrom(req);
    return { status: 201, body: await bookingService.book(user.id, asObject(body)) };
  });

  router.get('/api/bookings/:reference', async ({ req, params }) => {
    const user = authFrom(req);
    return { body: await bookingService.getBooking(user.id, params.reference) };
  });

  router.post('/api/bookings/:reference/pay', async ({ req, params, body }) => {
    const user = authFrom(req);
    return { body: await bookingService.pay(user.id, params.reference, asObject(body)) };
  });

  router.post('/api/bookings/:reference/cancel', async ({ req, params }) => {
    const user = authFrom(req);
    return { body: await bookingService.cancel(user.id, params.reference) };
  });

  /// ---- Build 8: Refunds, Waitlist, and Expiry ----
  router.post('/api/bookings/:reference/refund', async ({ req, params }) => {
    const user = authFrom(req);
    return { body: await bookingService.refund(user.id, params.reference) };
  });

  router.post('/api/tiers/:tierId/waitlist', async ({ req, params }) => {
    const user = authFrom(req);
    return { status: 201, body: await bookingService.joinWaitlist(user.id, params.tierId) };
  });

  router.get('/api/waitlist', async ({ req }) => {
    const user = authFrom(req);
    return { body: { entries: await bookingService.listMyWaitlist(user.id) } };
  });

  router.post('/api/waitlist/:id/claim', async ({ req, params }) => {
    const user = authFrom(req);
    return { status: 201, body: await bookingService.claimWaitlist(user.id, params.id) };
  });

  router.post('/api/admin/expire', async ({ req, body }) => {
    authFrom(req);
    const input = body ? asObject(body) : {};
    return {
      body: await bookingService.expireStale({
        now: input.now ? new Date(input.now) : new Date(),
        pendingTtlMinutes: input.pendingTtlMinutes ?? 15,
      }),
    };
  });

  // ---- Build 9: Health check ----
  router.get('/api/health', async () => {
    return {
      status: 200,
      body: {
        status: 'ok',
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
      },
    };
  });
}
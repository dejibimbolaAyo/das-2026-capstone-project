import { openApiDocument } from './openapi.js';
import { requireUser, requireRole } from './guards.js';

function toNumber(value) {
  return value === undefined || value === '' ? undefined : Number(value);
}

function searchCriteria(query) {
  return {
    q: query.q,
    city: query.city,
    from: query.from,
    to: query.to,
    maxPriceCents: toNumber(query.maxPriceCents),
    onlyAvailable: query.onlyAvailable === 'true' || query.onlyAvailable === '1',
  };
}

export function registerApiRoutes(
  router,
  { eventService, bookingService, authService, tokenSecret },
) {
  const authOptions = { secret: tokenSecret };

  router.get('/openapi.json', () => ({
    status: 200,
    body: openApiDocument,
  }));

  // Authentication
  router.post('/api/auth/signup', async ({ body }) => ({
    status: 201,
    body: await authService.signup(body),
  }));

  router.post('/api/auth/login', async ({ body }) => ({
    status: 200,
    body: await authService.login(body),
  }));

  router.get('/api/auth/me', async ({ request }) => {
    const user = requireUser(request, authOptions);

    return {
      status: 200,
      body: { user: await authService.getMe(user.userId) },
    };
  });

  // Public event browsing
  router.get('/api/events', async ({ query }) => ({
    status: 200,
    body: {
      events: await eventService.searchPublishedEvents(
        searchCriteria(query),
        query.sort || 'date',
      ),
    },
  }));

  router.get('/api/events/:id', async ({ request, params }) => {
    const user = request.headers.authorization
      ? requireUser(request, authOptions)
      : undefined;

    return {
      status: 200,
      body: await eventService.getEvent(user?.userId, params.id),
    };
  });

  // Each organizer can list only their own events.
  router.get('/api/organizer/events', async ({ request }) => {
    const user = requireRole(request, 'organizer', authOptions);

    return {
      status: 200,
      body: { events: await eventService.listOwnEvents(user.userId) },
    };
  });
  // Organizer-only event management
  router.post('/api/events', async ({ request, body }) => {
    const user = requireRole(request, 'organizer', authOptions);

    return {
      status: 201,
      body: await eventService.createEvent(user.userId, body),
    };
  });

  router.post('/api/events/:id/tiers', async ({ request, params, body }) => {
    const user = requireRole(request, 'organizer', authOptions);

    return {
      status: 201,
      body: await eventService.addTier(user.userId, params.id, body),
    };
  });

  router.post('/api/events/:id/publish', async ({ request, params }) => {
    const user = requireRole(request, 'organizer', authOptions);

    return {
      status: 200,
      body: await eventService.publishEvent(user.userId, params.id),
    };
  });

  router.post('/api/events/:id/unpublish', async ({ request, params }) => {
    const user = requireRole(request, 'organizer', authOptions);

    return {
      status: 200,
      body: await eventService.unpublishEvent(user.userId, params.id),
    };
  });

  // Attendee-only booking and payment
  router.post('/api/bookings', async ({ request, body }) => {
    const user = requireRole(request, 'attendee', authOptions);

    return {
      status: 201,
      body: await bookingService.book(user.userId, body),
    };
  });

  // Return only the authenticated attendee's bookings.
  router.get('/api/bookings', async ({ request }) => {
    const user = requireRole(request, 'attendee', authOptions);

    return {
      status: 200,
      body: { bookings: await bookingService.listBookings(user.userId) },
    };
  });

  router.get('/api/bookings/:reference', async ({ request, params }) => {
    const user = requireRole(request, 'attendee', authOptions);

    return {
      status: 200,
      body: await bookingService.getBooking(user.userId, params.reference),
    };
  });

  router.post('/api/bookings/:reference/pay', async ({ request, params, body }) => {
    const user = requireRole(request, 'attendee', authOptions);

    return {
      status: 200,
      body: await bookingService.pay(user.userId, params.reference, body),
    };
  });

  router.post('/api/bookings/:reference/cancel', async ({ request, params }) => {
    const user = requireRole(request, 'attendee', authOptions);

    return {
      status: 200,
      body: await bookingService.cancel(user.userId, params.reference),
    };
  });

  return router;
}

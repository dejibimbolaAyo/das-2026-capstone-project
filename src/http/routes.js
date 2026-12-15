// API routes. Each handler only translates HTTP into a service call and the
// result back into HTTP. No business rules here.
//
// Build 9: who is calling comes from a signed token (Authorization: Bearer ...),
// and each route says which roles may use it.

import { createGuards } from './guards.js';
import { openApiDocument } from './openapi.js';

// Query strings are always text. Turn the number and flag fields into real
// types, and let the domain rules decide whether they are valid.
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

export function registerApiRoutes(router, {
  eventService,
  bookingService,
  waitlistService,
  authService,
  checkinService,
  authSecret,
  repository,
  now,
}) {
  const { optionalUser, requireUser, requireRole } =
    createGuards({ authSecret, repository, now });

  router.get('/openapi.json', () => ({ status: 200, body: openApiDocument }));

  // --- Accounts: anyone can reach these two ---
  router.post('/api/auth/signup', async ({ body }) => ({ status: 201, body: await authService.signup(body) }));
  router.post('/api/auth/login', async ({ body }) => ({ status: 200, body: await authService.login(body) }));
  router.get('/api/auth/me', async ({ request }) => ({
    status: 200,
    body: await authService.me((await requireUser(request)).id),
  }));

  // --- Events: organizers write, everyone reads ---
  router.post('/api/events', async ({ request, body }) => ({
    status: 201,
    body: await eventService.createEvent((await requireRole(request, 'organizer')).id, body),
  }));

  router.get('/api/events', async ({ query }) => ({
    status: 200,
    body: await eventService.searchPublishedEventsPage(searchCriteria(query), query.sort || 'date', {
      limit: toNumber(query.limit),
      offset: toNumber(query.offset),
    }),
  }));

  // The organizer's own events, drafts included.
  router.get('/api/my/events', async ({ request }) => ({
    status: 200,
    body: { events: await eventService.listOwnEvents((await requireRole(request, 'organizer')).id) },
  }));

  router.get('/api/events/:id', async ({ request, params }) => ({
    status: 200,
    body: await eventService.getEvent((await optionalUser(request))?.id, params.id),
  }));

  router.post('/api/events/:id/tiers', async ({ request, params, body }) => ({
    status: 201,
    body: await eventService.addTier((await requireRole(request, 'organizer')).id, params.id, body),
  }));

  router.post('/api/events/:id/publish', async ({ request, params }) => ({
    status: 200,
    body: await eventService.publishEvent((await requireRole(request, 'organizer')).id, params.id),
  }));

  router.post('/api/events/:id/unpublish', async ({ request, params }) => ({
    status: 200,
    body: await eventService.unpublishEvent((await requireRole(request, 'organizer')).id, params.id),
  }));

  // --- Bookings: attendees only, and only their own ---
  router.post('/api/bookings', async ({ request, body }) => ({
    status: 201,
    body: await bookingService.book((await requireRole(request, 'attendee')).id, body),
  }));

  // --- Check-in: staff only ---
  router.post('/api/checkin', async ({ request, body }) => {
    await requireRole(request, 'staff');

    return {
      status: 200,
      body: await checkinService.checkIn({
        token: body?.token,
        eventId: body?.eventId,
      }),
    };
  });

  // --- Waitlist: attendees only ---
  router.post('/api/waitlist', async ({ request, body }) => ({
    status: 201,
    body: await waitlistService.join(
      (await requireRole(request, 'attendee')).id,
      body,
    ),
  }));

  router.get('/api/waitlist', async ({ request }) => ({
    status: 200,
    body: {
      offers: await waitlistService.listMine(
        (await requireRole(request, 'attendee')).id,
      ),
    },
  }));

  router.post('/api/waitlist/:offerId/accept', async ({ request, params }) => ({
    status: 200,
    body: await waitlistService.accept(
      (await requireRole(request, 'attendee')).id,
      params.offerId,
    ),
  }));

  router.get('/api/bookings', async ({ request }) => ({
    status: 200,
    body: { bookings: await bookingService.listMine((await requireRole(request, 'attendee')).id) },
  }));

  router.get('/api/bookings/:reference', async ({ request, params }) => ({
    status: 200,
    body: await bookingService.getBooking((await requireRole(request, 'attendee')).id, params.reference),
  }));

  router.post('/api/bookings/:reference/pay', async ({ request, params, body }) => ({
    status: 200,
    body: await bookingService.pay((await requireRole(request, 'attendee')).id, params.reference, body),
  }));

  router.post('/api/bookings/:reference/cancel', async ({ request, params }) => ({
    status: 200,
    body: await bookingService.cancel((await requireRole(request, 'attendee')).id, params.reference),
  }));

  return router;
}

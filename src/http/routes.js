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

export function registerApiRoutes(router, { eventService, bookingService, authService, ticketService, checkinService, authSecret, now }) {
  const { optionalUser, requireUser, requireRole } = createGuards({ authSecret, now });

  router.get('/openapi.json', () => ({ status: 200, body: openApiDocument }));

  // --- Accounts: anyone can reach these two ---
  router.post('/api/auth/signup', async ({ body }) => ({ status: 201, body: await authService.signup(body) }));
  router.post('/api/auth/login', async ({ body }) => ({ status: 200, body: await authService.login(body) }));
  router.get('/api/auth/me', async ({ request }) => ({
    status: 200,
    body: await authService.me(requireUser(request).id),
  }));

  // --- Events: organizers write, everyone reads ---
  router.post('/api/events', async ({ request, body }) => ({
    status: 201,
    body: await eventService.createEvent(requireRole(request, 'organizer').id, body),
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
    body: { events: await eventService.listOwnEvents(requireRole(request, 'organizer').id) },
  }));

  router.get('/api/events/:id', async ({ request, params }) => ({
    status: 200,
    body: await eventService.getEvent(optionalUser(request)?.id, params.id),
  }));

  router.post('/api/events/:id/tiers', async ({ request, params, body }) => ({
    status: 201,
    body: await eventService.addTier(requireRole(request, 'organizer').id, params.id, body),
  }));

  router.post('/api/events/:id/publish', async ({ request, params }) => ({
    status: 200,
    body: await eventService.publishEvent(requireRole(request, 'organizer').id, params.id),
  }));

  router.post('/api/events/:id/unpublish', async ({ request, params }) => ({
    status: 200,
    body: await eventService.unpublishEvent(requireRole(request, 'organizer').id, params.id),
  }));

  router.post('/api/events/:id/staff', async ({ request, params, body }) => ({
    status: 201,
    body: await eventService.assignStaff(requireRole(request, 'organizer').id, params.id, body),
  }));

  router.post('/api/events/:eventId/tiers/:tierId/waitlist', async ({ request, params, body }) => ({
    status: 201,
    body: await bookingService.joinWaitlist(requireRole(request, 'attendee').id, params.eventId, params.tierId, body),
  }));
  router.get('/api/waitlist', async ({ request }) => ({
    status: 200,
    body: { offers: await bookingService.listMyWaitlistOffers(requireRole(request, 'attendee').id) },
  }));
  router.post('/api/waitlist/offers/:offerId/accept', async ({ request, params }) => ({
    status: 201,
    body: await bookingService.acceptWaitlistOffer(requireRole(request, 'attendee').id, params.offerId),
  }));

  // --- Bookings: attendees only, and only their own ---
  router.post('/api/bookings', async ({ request, body }) => ({
    status: 201,
    body: await bookingService.book(requireRole(request, 'attendee').id, body),
  }));

  router.get('/api/bookings', async ({ request }) => ({
    status: 200,
    body: { bookings: await bookingService.listMine(requireRole(request, 'attendee').id) },
  }));

  router.get('/api/bookings/:reference', async ({ request, params }) => ({
    status: 200,
    body: await bookingService.getBooking(requireRole(request, 'attendee').id, params.reference),
  }));

  router.post('/api/bookings/:reference/pay', async ({ request, params, body }) => ({
    status: 200,
    body: await bookingService.pay(requireRole(request, 'attendee').id, params.reference, body),
  }));

  router.post('/api/bookings/:reference/cancel', async ({ request, params }) => ({
    status: 200,
    body: await bookingService.cancel(requireRole(request, 'attendee').id, params.reference),
  }));

  router.post('/api/bookings/:reference/ticket', async ({ request, params }) => ({
    status: 200,
    body: await ticketService.issue(requireRole(request, 'attendee').id, params.reference),
  }));

  router.post('/api/checkins', async ({ request, body }) => ({
    status: 200,
    body: await checkinService.checkIn(requireRole(request, 'staff').id, body?.token),
  }));

  return router;
}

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

// ?limit and ?offset for the lists that can grow. The service checks the values.
const pagingOf = (query) => ({ limit: toNumber(query.limit), offset: toNumber(query.offset) });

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

// Limits are counted per client address. Only the connection's own address is
// used: X-Forwarded-For is set by the client, so it can be faked.
const clientAddress = (request) => request.socket.remoteAddress ?? 'unknown';

export function registerApiRoutes(
  router,
  { eventService, bookingService, waitlistService, staffService, checkinService, rateLimiters, authService, authSecret, now },
) {
  const { optionalUser, requireUser, requireRole } = createGuards({ authSecret, now });

  router.get('/openapi.json', () => ({ status: 200, body: openApiDocument }));

  // --- Accounts: anyone can reach these two ---
  router.post('/api/auth/signup', async ({ body }) => ({ status: 201, body: await authService.signup(body) }));
  router.post('/api/auth/login', async ({ request, body }) => {
    rateLimiters.login.consume(clientAddress(request));
    return { status: 200, body: await authService.login(body) };
  });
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
    body: await eventService.searchPublishedEventsPage(searchCriteria(query), query.sort || 'date', pagingOf(query)),
  }));

  // The organizer's own events, drafts included.
  router.get('/api/my/events', async ({ request, query }) => ({
    status: 200,
    body: await eventService.listOwnEvents(requireRole(request, 'organizer').id, pagingOf(query)),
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

  // --- Staff for an event: only its organizer manages them ---
  router.post('/api/events/:id/staff', async ({ request, params, body }) => ({
    status: 201,
    body: await staffService.assign(requireRole(request, 'organizer').id, params.id, body),
  }));

  router.get('/api/events/:id/staff', async ({ request, params }) => ({
    status: 200,
    body: { staff: await staffService.listForEvent(requireRole(request, 'organizer').id, params.id) },
  }));

  router.post('/api/events/:id/unpublish', async ({ request, params }) => ({
    status: 200,
    body: await eventService.unpublishEvent(requireRole(request, 'organizer').id, params.id),
  }));

  // The events a staff member may check people in at.
  router.get('/api/my/assignments', async ({ request }) => ({
    status: 200,
    body: { events: await staffService.listAssignments(requireRole(request, 'staff').id) },
  }));

  // --- Bookings: attendees only, and only their own ---
  router.post('/api/bookings', async ({ request, body }) => ({
    status: 201,
    body: await bookingService.book(requireRole(request, 'attendee').id, body),
  }));

  router.get('/api/bookings', async ({ request, query }) => ({
    status: 200,
    body: await bookingService.listMinePage(requireRole(request, 'attendee').id, pagingOf(query)),
  }));

  router.get('/api/bookings/:reference', async ({ request, params }) => ({
    status: 200,
    body: await bookingService.getBooking(requireRole(request, 'attendee').id, params.reference),
  }));

  router.post('/api/bookings/:reference/pay', async ({ request, params, body }) => ({
    status: 200,
    body: await bookingService.pay(requireRole(request, 'attendee').id, params.reference, body),
  }));

  router.get('/api/bookings/:reference/refund', async ({ request, params }) => ({
    status: 200,
    body: await bookingService.previewRefund(requireRole(request, 'attendee').id, params.reference),
  }));

  // The token to show as a QR code.
  router.get('/api/bookings/:reference/ticket', async ({ request, params }) => ({
    status: 200,
    body: await checkinService.issueTicket(requireRole(request, 'attendee').id, params.reference),
  }));

  router.post('/api/bookings/:reference/cancel', async ({ request, params }) => ({
    status: 200,
    body: await bookingService.cancel(requireRole(request, 'attendee').id, params.reference),
  }));

  // --- Waitlist: attendees only, and only their own entries ---
  router.post('/api/waitlist', async ({ request, body }) => ({
    status: 201,
    body: await waitlistService.join(requireRole(request, 'attendee').id, body),
  }));

  router.get('/api/waitlist', async ({ request, query }) => ({
    status: 200,
    body: await waitlistService.listMinePage(requireRole(request, 'attendee').id, pagingOf(query)),
  }));

  // Accepting an offer creates a booking, which is then paid for as usual.
  router.post('/api/waitlist/:id/accept', async ({ request, params }) => ({
    status: 201,
    body: await waitlistService.accept(requireRole(request, 'attendee').id, params.id),
  }));

  // --- Check-in: assigned staff only ---
  router.post('/api/checkin', async ({ request, body }) => {
    const staff = requireRole(request, 'staff');
    rateLimiters.checkin.consume(clientAddress(request));
    return { status: 200, body: await checkinService.checkIn(staff.id, body) };
  });

  return router;
}

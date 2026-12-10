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

// Who is calling, as far as the network says. X-Forwarded-For is NOT read: a
// caller can type anything into that header, which would make the limit useless.
const callerAddress = (request) => request.socket?.remoteAddress ?? 'unknown';

export function registerApiRoutes(
  router,
  { eventService, bookingService, waitlistService, authService, checkinService, authSecret, now, limitLogins = () => {}, limitCheckins = () => {} },
) {
  const { optionalUser, requireUser, requireRole } = createGuards({ authSecret, now });

  router.get('/openapi.json', () => ({ status: 200, body: openApiDocument }));

  // --- Accounts: anyone can reach these two ---
  // Build 11: login and signup are rate limited per IP address.
  router.post('/api/auth/signup', async ({ request, body }) => {
    limitLogins(callerAddress(request));
    return { status: 201, body: await authService.signup(body) };
  });
  router.post('/api/auth/login', async ({ request, body }) => {
    limitLogins(callerAddress(request));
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

  // Edit an event or one of its tiers. Only the organizer who owns it.
  router.patch('/api/events/:id', async ({ request, params, body }) => ({
    status: 200,
    body: await eventService.updateEvent(requireRole(request, 'organizer').id, params.id, body),
  }));

  router.patch('/api/events/:id/tiers/:tierId', async ({ request, params, body }) => ({
    status: 200,
    body: await eventService.updateTier(requireRole(request, 'organizer').id, params.id, params.tierId, body),
  }));

  // Who booked MY event. Organizers see their own events only.
  router.get('/api/events/:id/bookings', async ({ request, params, query }) => ({
    status: 200,
    body: await eventService.listEventBookings(requireRole(request, 'organizer').id, params.id, {
      limit: toNumber(query.limit),
      offset: toNumber(query.offset),
    }),
  }));

  router.post('/api/events/:id/publish', async ({ request, params }) => ({
    status: 200,
    body: await eventService.publishEvent(requireRole(request, 'organizer').id, params.id),
  }));

  router.post('/api/events/:id/unpublish', async ({ request, params }) => ({
    status: 200,
    body: await eventService.unpublishEvent(requireRole(request, 'organizer').id, params.id),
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

  // What cancelling would pay back, so the screen can show it before the person confirms.
  router.get('/api/bookings/:reference/refund-preview', async ({ request, params }) => ({
    status: 200,
    body: await bookingService.previewCancel(requireRole(request, 'attendee').id, params.reference),
  }));

  // --- Tickets and the door (Build 11) ---
  // The signed code that goes in the QR. Attendees get it for their own paid booking.
  router.get('/api/bookings/:reference/ticket', async ({ request, params }) => ({
    status: 200,
    body: await checkinService.issueTicket(requireRole(request, 'attendee').id, params.reference),
  }));

  // The organizer says which staff account may scan this event.
  router.post('/api/events/:id/staff', async ({ request, params, body }) => ({
    status: 201,
    body: await checkinService.assignStaff(requireRole(request, 'organizer').id, params.id, body),
  }));

  // The events a staff account may scan, for the check-in screen.
  router.get('/api/my/staff-events', async ({ request }) => ({
    status: 200,
    body: { events: await checkinService.listAssignedEvents(requireRole(request, 'staff').id) },
  }));

  // Staff only. The role is checked before the rate limit counts, so an
  // attendee's request is a plain FORBIDDEN.
  router.post('/api/checkin', async ({ request, body }) => {
    const staff = requireRole(request, 'staff');
    limitCheckins(callerAddress(request));
    return { status: 200, body: await checkinService.scan(staff.id, body) };
  });

  // --- Waitlist (Build 10): attendees only ---
  router.post('/api/tiers/:tierId/waitlist', async ({ request, params, body }) => ({
    status: 201,
    body: await waitlistService.join(requireRole(request, 'attendee').id, params.tierId, body),
  }));

  router.get('/api/my/waitlist', async ({ request }) => ({
    status: 200,
    body: { entries: await waitlistService.listMine(requireRole(request, 'attendee').id) },
  }));

  router.post('/api/waitlist/:id/accept', async ({ request, params }) => ({
    status: 200,
    body: await waitlistService.accept(requireRole(request, 'attendee').id, params.id),
  }));

  return router;
}

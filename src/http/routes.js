// API routes. Each handler only translates HTTP into a service call and the
// result back into HTTP. No business rules here.
//
// Build 9: who is calling comes from a signed token (Authorization: Bearer ...),
// and each route says which roles may use it.

import { createGuards } from './guards.js';
import { openApiDocument } from './openapi.js';
import { DomainError } from '../domain/errors.js';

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

export function registerApiRoutes(router, { eventService, bookingService, waitlistService, checkinService, authService, authSecret, identityMode = 'bearer', now }) {
  const { optionalUser, requireUser, requireRole } = createGuards({ authSecret, now });
   // Build 4 uses x-user-id as temporary caller identity.
   // Later builds use verified bearer tokens and server-checked roles.
  function getActor(request, role) {
    if (identityMode === 'x-user-id') {
      const userId = request.headers['x-user-id'];

      if (typeof userId !== 'string' || !userId.trim()) {
        throw new DomainError('UNAUTHENTICATED', 'The x-user-id header is required.');
      }

      return { id: userId.trim() };
    }

    return requireRole(request, role);
  }

  function getOptionalActor(request) {
    if (identityMode === 'x-user-id') {
      const userId = request.headers['x-user-id'];

      if (typeof userId === 'string' && userId.trim()) {
        return { id: userId.trim() };
      }

      return null;
    }

    return optionalUser(request);
  }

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
    body: await eventService.createEvent(getActor(request, 'organizer').id, body),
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
    body: { events: await eventService.listOwnEvents(getActor(request, 'organizer').id) },
  }));

  router.get('/api/events/:id', async ({ request, params }) => ({
    status: 200,
    body: await eventService.getEvent(getOptionalActor(request)?.id, params.id),
  }));

  router.post('/api/events/:id/tiers', async ({ request, params, body }) => ({
    status: 201,
    body: await eventService.addTier(getActor(request, 'organizer').id, params.id, body),
  }));

  router.post('/api/events/:id/publish', async ({ request, params }) => ({
    status: 200,
    body: await eventService.publishEvent(getActor(request, 'organizer').id, params.id),
  }));

  router.post('/api/events/:id/unpublish', async ({ request, params }) => ({
    status: 200,
    body: await eventService.unpublishEvent(getActor(request, 'organizer').id, params.id),
  }));

  // --- Waitlist: attendees join sold-out ticket tiers ---
  router.post('/api/waitlist', async ({ request, body }) => ({
    status: 201,
    body: await waitlistService.join(getActor(request, 'attendee').id, body),
  }));
  router.get('/api/waitlist/offers', async ({ request }) => ({
  status: 200,
  body: {
    offers: await waitlistService.listMyOffers(
      getActor(request, 'attendee').id,
    ),
  },
  }));
  router.post('/api/waitlist/offers/:offerId/accept', async ({ request, params }) => ({
    status: 200,
    body: await waitlistService.acceptOffer(getActor(request, 'attendee').id, params.offerId),
  }));

  // --- Bookings: attendees only, and only their own ---
  router.post('/api/bookings', async ({ request, body }) => ({
    status: 201,
    body: await bookingService.book(getActor(request, 'attendee').id, body),
  }));

  router.get('/api/bookings', async ({ request }) => ({
    status: 200,
    body: { bookings: await bookingService.listMine(getActor(request, 'attendee').id) },
  }));

  router.get('/api/bookings/:reference', async ({ request, params }) => ({
    status: 200,
    body: await bookingService.getBooking(getActor(request, 'attendee').id, params.reference),
  }));

  router.post('/api/bookings/:reference/pay', async ({ request, params, body }) => ({
    status: 200,
    body: await bookingService.pay(getActor(request, 'attendee').id, params.reference, body),
  }));

  router.post('/api/bookings/:reference/cancel', async ({ request, params }) => ({
    status: 200,
    body: await bookingService.cancel(getActor(request, 'attendee').id, params.reference),
  }));
  // --- Tickets and check-in ---
  // An attendee gets a signed QR code for their own paid booking.
  router.get('/api/bookings/:reference/ticket', async ({ request, params }) => {
    // getBooking already refuses bookings that belong to someone else.
    const booking = await bookingService.getBooking(getActor(request, 'attendee').id, params.reference);
    return { status: 200, body: checkinService.issueTicket(booking) };
  });

  // Staff scan a code at the door. Attendees get FORBIDDEN from the role check.
  router.post('/api/checkin', async ({ request, body }) => {
    getActor(request, 'organizer');
    return { status: 200, body: await checkinService.checkIn(body) };
  });
  return router;
}



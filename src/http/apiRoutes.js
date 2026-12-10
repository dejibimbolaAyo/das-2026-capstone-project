
import { Router } from './router.js';

import {
  createEvent,
  addTier,
  publishEvent,
  unpublishEvent,
  listPublishedEvents,
} from '../services/eventService.js';

import {
  createBooking,
  payBooking,
  cancelBooking,
} from '../services/bookingService.js';

import { createMockPaymentGateway } from '../lib/mockPaymentGateway.js';
import { registerAuthRoutes } from '../routes/auth.js';
import { DomainError } from '../domain/errors.js';
import { requireUser, requireRole } from './guards.js';

import {
  joinWaitlist,
  acceptWaitlistOffer,
} from '../services/waitlistService.js';

import { checkInTicket } from '../services/checkinService.js';
import { signTicketToken } from '../lib/ticketToken.js';

function requireBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new DomainError('VALIDATION', 'A JSON request body is required');
  }

  return body;
}

function parseBoolean(value) {
  if (value === null || value === undefined) return false;
  if (value === 'true') return true;
  if (value === 'false') return false;

  throw new DomainError(
    'VALIDATION',
    'onlyAvailable must be true or false'
  );
}

function parseInteger(value, field) {
  if (value === undefined) return undefined;

  const number = Number(value);

  if (!Number.isInteger(number)) {
    throw new DomainError(
      'VALIDATION',
      `${field} must be a whole number`
    );
  }

  return number;
}

// Attach a signed ticket token to paid bookings.
// The token is generated when needed and is not stored in the database.
function addTicketToken(booking) {
  if (booking.status !== 'paid') {
    return booking;
  }

  return {
    ...booking,
    ticketToken: signTicketToken(booking.reference),
  };
}

export function createApiRouter({
  router = new Router(),
  repository,
  paymentGateway = createMockPaymentGateway(),
} = {}) {
  if (!repository) {
    throw new Error('A repository is required to create the API router');
  }

  registerAuthRoutes(router, repository);

  // Create an event
  router.post('/api/events', async ({ request, body }) => {
    const user = requireUser(request);
    requireRole(user, 'organizer');

    const event = await createEvent(
      repository,
      requireBody(body),
      user.id
    );

    return { status: 201, body: event };
  });

  // Unpublish an event
  router.post('/api/events/:id/unpublish', async ({ params, request }) => {
    const user = requireUser(request);
    requireRole(user, 'organizer');

    const event = await unpublishEvent(
      repository,
      params.id,
      user.id
    );

    return { status: 200, body: event };
  });

  // Add a ticket tier
  router.post('/api/events/:id/tiers', async ({ params, body, request }) => {
    const user = requireUser(request);
    requireRole(user, 'organizer');

    const tier = await addTier(
      repository,
      params.id,
      requireBody(body),
      user.id
    );

    return { status: 201, body: tier };
  });

  // Publish an event
  router.post('/api/events/:id/publish', async ({ params, request }) => {
    const user = requireUser(request);
    requireRole(user, 'organizer');

    const event = await publishEvent(
      repository,
      params.id,
      user.id
    );

    return { status: 200, body: event };
  });

  // List and search published events
  router.get('/api/events', async ({ request }) => {
    const url = new URL(request.url, 'http://localhost');

    const criteria = {
      query: url.searchParams.get('query') ?? undefined,
      city: url.searchParams.get('city') ?? undefined,
      from: url.searchParams.get('from') ?? undefined,
      to: url.searchParams.get('to') ?? undefined,
      maxPriceCents: parseInteger(
        url.searchParams.get('maxPriceCents') ?? undefined,
        'maxPriceCents'
      ),
      onlyAvailable: parseBoolean(
        url.searchParams.get('onlyAvailable')
      ),
    };

    const sortBy = url.searchParams.get('sortBy') ?? 'date';

    const events = await listPublishedEvents(
      repository,
      criteria,
      sortBy
    );

    return { status: 200, body: events };
  });

  // Get one published event
  router.get('/api/events/:id', async ({ params }) => {
    const event = await repository.getEventById(params.id);

    if (!event || event.status !== 'published') {
      throw new DomainError('NOT_FOUND', 'Event not found');
    }

    const tiers = await repository.listTiersByEventId(event.id);

    return {
      status: 200,
      body: { ...event, tiers },
    };
  });

  // Get the organizer's events
  router.get('/api/organizer/events', async ({ request }) => {
    const user = requireUser(request);
    requireRole(user, 'organizer');

    const events = await repository.listEvents();
    const organizerEvents = [];

    for (const event of events) {
      if (event.organizerId !== user.id) continue;

      const tiers = await repository.listTiersByEventId(event.id);

      organizerEvents.push({
        ...event,
        tiers,
      });
    }

    return { status: 200, body: organizerEvents };
  });

  // Get the attendee's bookings and ticket tokens
  router.get('/api/bookings', async ({ request }) => {
    const user = requireUser(request);
    requireRole(user, 'attendee');

    const bookings = await repository.listBookingsByUserId(user.id);

    return {
      status: 200,
      body: bookings.map(addTicketToken),
    };
  });

  // Create a booking
  router.post('/api/bookings', async ({ request, body }) => {
    const user = requireUser(request);
    requireRole(user, 'attendee');

    const input = requireBody(body);

    const booking = await createBooking(
      repository,
      input.tierId,
      user.id,
      input.quantity
    );

    return { status: 201, body: booking };
  });

  // Pay for a booking and return its signed ticket token
  router.post('/api/bookings/:reference/pay', async ({
    request,
    params,
    body,
  }) => {
    const user = requireUser(request);
    requireRole(user, 'attendee');

    const input = requireBody(body ?? {});

    const booking = await payBooking(
      repository,
      params.reference,
      user.id,
      paymentGateway,
      { decline: input.decline === true }
    );

    return {
      status: 200,
      body: addTicketToken(booking),
    };
  });

  // Cancel a booking
  router.post('/api/bookings/:reference/cancel', async ({
    params,
    request,
  }) => {
    const user = requireUser(request);
    requireRole(user, 'attendee');

    const booking = await cancelBooking(
      repository,
      params.reference,
      user.id,
      paymentGateway
    );

    return { status: 200, body: booking };
  });

  // Join a waitlist
  router.post('/api/waitlist', async ({ request, body }) => {
    const user = requireUser(request);
    requireRole(user, 'attendee');

    const input = requireBody(body);

    const entry = await joinWaitlist(
      repository,
      input.tierId,
      user.id,
      input.quantity
    );

    return { status: 201, body: entry };
  });

  // Accept a waitlist offer
  router.post('/api/waitlist/:id/accept', async ({ request, params }) => {
    const user = requireUser(request);
    requireRole(user, 'attendee');

    const booking = await acceptWaitlistOffer(
      repository,
      params.id,
      user.id
    );

    return { status: 201, body: booking };
  });

  
  // Staff-only ticket check-in
  router.post('/api/checkin', async ({ request, body }) => {
    const user = requireUser(request);
    requireRole(user, 'staff');

    const input = requireBody(body);

    const result = await checkInTicket(
      repository,
      input.token,
      input.eventId
    );

    return { status: 200, body: result };
  });

  return router;
}
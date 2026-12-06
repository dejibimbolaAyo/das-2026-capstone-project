// Build 4: the API routes. Thin on purpose: read the request, call ONE service,
// return the result. No business rules here.

import { DomainError } from '../domain/errors.js';

// Until Build 7 (login), the caller says who they are with an x-user-id header.
function userIdFrom(req, { required = true } = {}) {
  const raw = req.headers['x-user-id'];
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (value === '') {
    if (!required) return undefined;
    throw new DomainError('UNAUTHENTICATED', 'The x-user-id header is required');
  }
  if (value.length > 100) throw new DomainError('VALIDATION', 'x-user-id is too long');
  return value;
}

function asObject(body) {
  if (body === undefined) return {};
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new DomainError('VALIDATION', 'The request body must be a JSON object');
  }
  return body;
}

export function registerRoutes(router, { eventService, bookingService }) {
  // ---- events ----
  router.post('/api/events', async ({ req, body }) => ({
    status: 201,
    body: await eventService.createEvent(userIdFrom(req), asObject(body)),
  }));

  router.get('/api/events', async ({ query }) => ({
    body: { events: await eventService.listEvents(Object.fromEntries(query)) },
  }));

  router.get('/api/events/:id', async ({ req, params }) => ({
    body: await eventService.getEvent(params.id, userIdFrom(req, { required: false })),
  }));

  router.post('/api/events/:id/tiers', async ({ req, params, body }) => ({
    status: 201,
    body: await eventService.addTier(userIdFrom(req), params.id, asObject(body)),
  }));

  router.post('/api/events/:id/publish', async ({ req, params }) => ({
    body: await eventService.publishEvent(userIdFrom(req), params.id),
  }));

  router.post('/api/events/:id/unpublish', async ({ req, params }) => ({
    body: await eventService.unpublishEvent(userIdFrom(req), params.id),
  }));

  // ---- bookings ----
  router.post('/api/bookings', async ({ req, body }) => ({
    status: 201,
    body: await bookingService.book(userIdFrom(req), asObject(body)),
  }));

  router.get('/api/bookings/:reference', async ({ req, params }) => ({
    body: await bookingService.getBooking(userIdFrom(req), params.reference),
  }));

  router.post('/api/bookings/:reference/pay', async ({ req, params, body }) => ({
    body: await bookingService.pay(userIdFrom(req), params.reference, asObject(body)),
  }));

  router.post('/api/bookings/:reference/cancel', async ({ req, params }) => ({
    body: await bookingService.cancel(userIdFrom(req), params.reference),
  }));
}
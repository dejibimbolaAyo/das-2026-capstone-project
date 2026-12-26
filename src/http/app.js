import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Router } from './router.js';
import { MemoryRepository } from '../repositories/memory.js';
import { EventService } from '../services/eventService.js';
import { BookingService } from '../services/bookingService.js';
import { requireRole, requireUser } from './guards.js';
import { MockPaymentGateway } from '../lib/mockPaymentGateway.js';
import { DomainError } from '../domain/errors.js';
import { AuthService } from '../services/authService.js';
import { Clock } from '../lib/clock.js';
import { SeatService } from '../services/seatService.js';
import { WaitlistService } from '../services/waitlistService.js';
import { runMaintenance } from '../jobs/maintenance.js';
import { CheckinService } from '../services/checkinService.js';
import { applySecurityHeaders } from './securityHeaders.js';
import { createRateLimiter } from '../lib/rateLimit.js';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};

function sendJson(res, statusCode, body) {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function sendError(res, statusCode, code, message) {
  sendJson(res, statusCode, { error: { code, message } });
}

function domainStatus(error) {
  if (error.code === 'VALIDATION' || error.code === 'BAD_JSON' || error.code === 'INVALID') return 400;
  if (error.code === 'UNAUTHENTICATED' || error.code === 'INVALID_CREDENTIALS') return 401;
  if (error.code === 'EMAIL_TAKEN') return 409;
  if (error.code === 'NOT_FOUND') return 404;
  if (error.code === 'FORBIDDEN') return 403;
  if (error.code === 'RATE_LIMITED') return 429;
  if (error.code === 'PAYMENT_DECLINED') return 402;
  if (error.code === 'SOLD_OUT'
    || error.code === 'NOT_SOLD_OUT'
    || error.code === 'ALREADY_ON_WAITLIST'
    || error.code === 'OFFER_EXPIRED'
    || error.code === 'BOOKING_EXPIRED'
    || error.code === 'DUPLICATE_CHECKIN'
    || error.code === 'INVALID_STATE'
    || error.code === 'EVENT_STARTED'
    || error.code === 'INVALID_TRANSITION') return 409;
  return 500;
}

export async function readJson(req) {
  let body = '';
  for await (const chunk of req) body += chunk;
  if (body.trim() === '') return {};
  try {
    return JSON.parse(body);
  } catch {
    throw Object.assign(new Error('Invalid JSON'), { code: 'BAD_JSON', statusCode: 400 });
  }
}

export function createApp({
  publicDir,
  repository = new MemoryRepository(),
  paymentGateway = new MockPaymentGateway(),
  eventService = new EventService(repository),
  clock = new Clock(),
  seatService = new SeatService(repository),
  waitlistService = new WaitlistService(repository, clock, seatService),
  bookingService = new BookingService(repository, paymentGateway, clock),
  authService = new AuthService(repository),
  checkinService = new CheckinService(repository, clock),
} = {}) {
  const rootDir = publicDir
    ? path.resolve(publicDir)
    : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');

  const router = new Router();
  const limitLoginAttempts = createRateLimiter({ limit: 10, windowMs: 15 * 60 * 1000 });
  const limitCheckinAttempts = createRateLimiter({ limit: 30, windowMs: 60 * 1000 });
  bookingService.onSeatsFreed = (tierId) => waitlistService.offerNext(tierId);
  router.get('/health', (_req, res) => {
    sendJson(res, 200, { status: 'ok' });
  });

  router.post('/api/auth/signup', async (req, res) => {
    const { user, token } = await authService.register(
      req.body.email,
      req.body.password,
      req.body.role ?? 'attendee',
    );
    sendJson(res, 201, { user, token });
  });
  router.post('/api/auth/login', async (req, res) => {
    const { user, token } = await authService.login(req.body.email, req.body.password);
    sendJson(res, 200, { user, token });
  });
  router.get('/api/auth/me', requireUser, (req, res) => {
    const { id, email, role } = req.user;
    sendJson(res, 200, { id, email, role });
  });

  router.get('/api/events/mine', requireUser, requireRole('organizer'), async (req, res) => {
    sendJson(res, 200, await eventService.listOrganizerEvents(req.user.id));
  });
  router.get('/api/events/:id', async (req, res, params) => {
    sendJson(res, 200, await eventService.getEvent(params.id));
  });
  router.post('/api/events', requireUser, requireRole('organizer'), async (req, res) => {
    const event = await eventService.createEvent(req.body, req.user.id);
    sendJson(res, 201, event);
  });
  router.post('/api/events/:id/tiers', requireUser, requireRole('organizer'), async (req, res, params) => {
    const tier = await eventService.addTier(params.id, req.body, req.user.id);
    sendJson(res, 201, tier);
  });
  router.post('/api/events/:id/publish', requireUser, requireRole('organizer'), async (req, res, params) => {
    sendJson(res, 200, await eventService.publishEvent(params.id, req.user.id));
  });
  router.post('/api/events/:id/unpublish', requireUser, requireRole('organizer'), async (req, res, params) => {
    sendJson(res, 200, await eventService.unpublishEvent(params.id, req.user.id));
  });
  router.get('/api/events', async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const maxPrice = url.searchParams.get('maxPriceCents');
    const criteria = {
      q: url.searchParams.get('q') ?? '',
      city: url.searchParams.get('city') ?? undefined,
      from: url.searchParams.get('from') ?? undefined,
      to: url.searchParams.get('to') ?? undefined,
      maxPriceCents: maxPrice === null ? undefined : Number(maxPrice),
      onlyAvailable: url.searchParams.get('onlyAvailable') === 'true',
    };
    const sortBy = url.searchParams.get('sortBy') ?? url.searchParams.get('sort') ?? 'date';
    sendJson(res, 200, await eventService.listEvents(criteria, sortBy));
  });
  router.get('/api/bookings', requireUser, requireRole('attendee'), async (req, res) => {
    sendJson(res, 200, await bookingService.listForUser(req.user.id));
  });
  router.post('/api/bookings', requireUser, requireRole('attendee'), async (req, res) => {
    const booking = await bookingService.book(req.body.tierId, req.user.id, req.body.quantity);
    sendJson(res, 201, booking);
  });
  router.get('/api/bookings/:reference/refund', requireUser, requireRole('attendee'), async (req, res, params) => {
    const booking = await repository.getBookingByReference(params.reference);
    if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
    if (booking.userId !== req.user.id) throw new DomainError('NOT_FOUND', 'Booking not found');
    if (booking.status !== 'paid') {
      throw new DomainError('INVALID_TRANSITION', `Cannot cancel a ${booking.status} booking`);
    }
    const tier = await repository.getTier(booking.tierId);
    const event = await repository.getEvent(tier.eventId);
    const { calculateRefund } = await import('../domain/refundPolicy.js');
    const refundCents = calculateRefund({
      amountCents: booking.amountCents,
      startsAt: event.startsAt,
      now: clock.now(),
    });
    sendJson(res, 200, { refundCents });
  });
  router.post('/api/bookings/:reference/pay', requireUser, requireRole('attendee'), async (req, res, params) => {
    const booking = await bookingService.pay(params.reference, req.user.id, req.body);
    sendJson(res, 200, booking);
  });
  router.post('/api/bookings/:reference/cancel', requireUser, requireRole('attendee'), async (req, res, params) => {
    const booking = await bookingService.cancel(params.reference, req.user.id);
    sendJson(res, 200, booking);
  });
  router.post('/api/checkin', requireUser, requireRole('staff'), async (req, res) => {
    sendJson(res, 200, await checkinService.checkIn(req.body.code, req.body.eventId));
  });
  router.post('/api/waitlist', requireUser, requireRole('attendee'), async (req, res) => {
    const entry = await waitlistService.join(
      req.body.tierId,
      req.user.id,
      req.body.quantity ?? 1,
    );
    sendJson(res, 201, entry);
  });
  router.get('/api/waitlist/offers', requireUser, requireRole('attendee'), async (req, res) => {
    await waitlistService.expireOffers();
    sendJson(res, 200, waitlistService.listOffersForUser(req.user.id));
  });
  router.post('/api/waitlist/:offerId/accept', requireUser, requireRole('attendee'), async (req, res, params) => {
    const result = await waitlistService.acceptOffer(params.offerId, req.user.id);
    sendJson(res, 200, result);
  });
  router.post('/api/waitlist/offers/:offerId/accept', requireUser, requireRole('attendee'), async (req, res, params) => {
    const result = await waitlistService.acceptOffer(params.offerId, req.user.id);
    sendJson(res, 200, result);
  });

  const server = http.createServer(async (req, res) => {
    applySecurityHeaders(res);
    try {
      const url = new URL(req.url, 'http://localhost');

      if (req.method === 'POST' && url.pathname === '/api/auth/login') {
        limitLoginAttempts(req);
      }
      if (req.method === 'POST' && url.pathname === '/api/checkin') {
        limitCheckinAttempts(req);
      }

      if (url.pathname.startsWith('/api')
        && ['POST', 'PUT', 'PATCH'].includes(req.method)) {
        try {
          req.body = await readJson(req);
        } catch {
          sendError(res, 400, 'BAD_JSON', 'Request body contains invalid JSON');
          return;
        }
      }

      if (await router.handle(req, res)) return;

      if (url.pathname.startsWith('/api')) {
        sendError(res, 404, 'NOT_FOUND', 'API route not found');
        return;
      }

      let pathname;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch {
        sendError(res, 400, 'BAD_REQUEST', 'Invalid URL path');
        return;
      }

      if (pathname.includes('\0')) {
        sendError(res, 400, 'BAD_REQUEST', 'Invalid URL path');
        return;
      }

      const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const filePath = path.resolve(rootDir, relativePath);
      if (filePath !== rootDir && !filePath.startsWith(`${rootDir}${path.sep}`)) {
        sendError(res, 403, 'FORBIDDEN', 'Path is outside the public folder');
        return;
      }

      try {
        const data = await fs.readFile(filePath);
        const extension = path.extname(filePath).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[extension] || 'application/octet-stream',
          'Content-Length': data.length,
        });
        res.end(data);
      } catch (error) {
        if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
          sendError(res, 404, 'NOT_FOUND', 'File not found');
        } else {
          sendError(res, 500, 'INTERNAL_ERROR', 'An unexpected server error occurred');
        }
      }
    } catch (error) {
      if (error instanceof DomainError) {
        sendError(res, domainStatus(error), error.code, error.message);
      } else if (!res.headersSent) {
        sendError(res, 500, 'INTERNAL_ERROR', 'An unexpected server error occurred');
      } else {
        res.end();
      }
    }
  });
  server.__clock = clock;
  server.__seatService = seatService;
  server.__waitlistService = waitlistService;
  server.__bookingService = bookingService;
  server.__checkinService = checkinService;
  return server;
}

export default createApp;

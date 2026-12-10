import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createAppServer } from './http/app.js';
import { Router } from './http/router.js';
import { registerApiRoutes } from './http/routes.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';
import { createSqliteRepository } from './repositories/sqlite.js';
import { runMaintenance } from './jobs/maintenance.js';
import { systemClock } from './lib/clock.js';
import { createBookingService } from './services/bookingService.js';
import { createSeatService } from './services/seatService.js';
import { createWaitlistService } from './services/waitlistService.js';
import { createEventService } from './services/eventService.js';
import {
  AUTH_SECRET,
  BOOKING_HOLD_MINUTES,
  CHECKIN_RATE_LIMIT,
  DATABASE_PATH,
  LOGIN_RATE_LIMIT,
  MAINTENANCE_INTERVAL_MS,
  OFFER_MINUTES,
  PORT,
  RATE_LIMIT_WINDOW_MS,
  TICKET_SECRET,
} from './config.js';
import { createCheckinService } from './services/checkinService.js';
import { createRateLimiter } from './lib/rateLimit.js';
import { createAuthService } from './services/authService.js';

// The one place where the layers are wired together. Tests call this too, and
// can pass in their own repository or payment gateway. With no repository, it
// uses an empty SQLite database in memory.
export function createTicketingServer({
  repository = createSqliteRepository(),
  paymentGateway = createMockPaymentGateway(),
  // The secret that signs login tokens. Tests pass their own.
  authSecret = AUTH_SECRET ?? randomBytes(32).toString('hex'),
  // Build 11: the secret that signs ticket QR codes. No fixed default value.
  ticketSecret = TICKET_SECRET ?? randomBytes(32).toString('hex'),
  // Build 11: attempts per IP per window. Tests pass small numbers.
  loginLimit = LOGIN_RATE_LIMIT,
  checkinLimit = CHECKIN_RATE_LIMIT,
  rateLimitWindowMs = RATE_LIMIT_WINDOW_MS,
  // Build 10: what time is it? Tests pass a fake clock they can move.
  now = systemClock,
  holdMinutes = BOOKING_HOLD_MINUTES,
  offerMinutes = OFFER_MINUTES,
} = {}) {
  const seatService = createSeatService({ repository, offerMinutes, now });
  const eventService = createEventService({ repository, seatService, now });
  const bookingService = createBookingService({ repository, paymentGateway, seatService, holdMinutes, now });
  const waitlistService = createWaitlistService({ repository, seatService, bookingService, now });
  const authService = createAuthService({ repository, authSecret });
  if (ticketSecret === authSecret) {
    throw new Error('TICKET_SECRET must be different from AUTH_SECRET');
  }
  const checkinService = createCheckinService({ repository, ticketSecret, now });
  const router = registerApiRoutes(new Router(), {
    eventService,
    bookingService,
    waitlistService,
    authService,
    checkinService,
    authSecret,
    limitLogins: createRateLimiter({ max: loginLimit, windowMs: rateLimitWindowMs }),
    limitCheckins: createRateLimiter({ max: checkinLimit, windowMs: rateLimitWindowMs }),
  });
  const server = createAppServer({ router });
  // Tests use this to run the housekeeping job on demand.
  server.runMaintenance = () => runMaintenance({ repository, bookingService, seatService, now });
  return server;
}

// The real server keeps its data in a SQLite file, so it survives a restart.
export function startServer(port = PORT, databasePath = DATABASE_PATH) {
  const repository = createSqliteRepository({ path: databasePath });
  const server = createTicketingServer({ repository });
  // Build 10: look for expired holds and offers on a timer.
  const timer = setInterval(() => {
    server.runMaintenance().catch((error) => console.error('Maintenance job failed:', error));
  }, MAINTENANCE_INTERVAL_MS);
  timer.unref();
  server.on('close', () => {
    clearInterval(timer);
    repository.close();
  });
  server.listen(port, () => {
    console.log(`Event ticketing server listening on port ${port}`);
    console.log(`Data is stored in ${databasePath}`);
    if (!AUTH_SECRET) console.log('AUTH_SECRET is not set: logins end when the server restarts.');
    if (!TICKET_SECRET) console.log('TICKET_SECRET is not set: ticket QR codes stop working when the server restarts.');
  });

  const shutDown = () => server.close(() => process.exit(0));
  process.once('SIGINT', shutDown);
  process.once('SIGTERM', shutDown);
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer();
}

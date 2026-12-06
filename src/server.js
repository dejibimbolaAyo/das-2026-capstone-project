import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createAppServer } from './http/app.js';
import { Router } from './http/router.js';
import { registerApiRoutes } from './http/routes.js';
import { createMaintenanceJob } from './jobs/maintenance.js';
import { systemClock } from './lib/clock.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';
import { createSqliteRepository } from './repositories/sqlite.js';
import { createBookingService } from './services/bookingService.js';
import { createEventService } from './services/eventService.js';
import { AUTH_SECRET, DATABASE_PATH, MAINTENANCE_INTERVAL_SECONDS, PORT } from './config.js';
import { createAuthService } from './services/authService.js';
import { createSeatService } from './services/seatService.js';
import { createWaitlistService } from './services/waitlistService.js';

// The one place where the layers are wired together. Tests call this too, and
// can pass in their own repository, payment gateway or clock. With no
// repository, it uses an empty SQLite database in memory. The maintenance job
// (expiring holds and offers) runs on a timer only when an interval is given.
export function createTicketingServer({
  repository = createSqliteRepository(),
  paymentGateway = createMockPaymentGateway(),
  // The secret that signs login tokens. Tests pass their own.
  authSecret = AUTH_SECRET ?? randomBytes(32).toString('hex'),
  clock = systemClock,
  maintenanceIntervalMs = 0,
} = {}) {
  const seatService = createSeatService({ repository, clock });
  const eventService = createEventService({ repository });
  const bookingService = createBookingService({ repository, paymentGateway, clock, seatService });
  const waitlistService = createWaitlistService({ repository, bookingService, seatService, clock });
  const authService = createAuthService({ repository, authSecret });
  const router = registerApiRoutes(new Router(), {
    eventService,
    bookingService,
    waitlistService,
    authService,
    authSecret,
  });

  const server = createAppServer({ router });
  if (maintenanceIntervalMs > 0) {
    const maintenance = createMaintenanceJob({ bookingService, waitlistService });
    server.once('listening', () => maintenance.start(maintenanceIntervalMs));
    server.once('close', () => maintenance.stop());
  }
  return server;
}

// The real server keeps its data in a SQLite file, so it survives a restart.
export function startServer(port = PORT, databasePath = DATABASE_PATH) {
  const repository = createSqliteRepository({ path: databasePath });
  const server = createTicketingServer({
    repository,
    maintenanceIntervalMs: MAINTENANCE_INTERVAL_SECONDS * 1000,
  });
  server.on('close', () => repository.close());
  server.listen(port, () => {
    console.log(`Event ticketing server listening on port ${port}`);
    console.log(`Data is stored in ${databasePath}`);
    if (!AUTH_SECRET) console.log('AUTH_SECRET is not set: logins end when the server restarts.');
  });

  const shutDown = () => server.close(() => process.exit(0));
  process.once('SIGINT', shutDown);
  process.once('SIGTERM', shutDown);
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer();
}

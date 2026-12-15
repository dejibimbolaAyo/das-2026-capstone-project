
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';

import { createAppServer } from './http/app.js';
import { Router } from './http/router.js';
import { registerApiRoutes } from './http/routes.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';
import { createSqliteRepository } from './repositories/sqlite.js';

import { createAuthService } from './services/authService.js';
import { createBookingService } from './services/bookingService.js';
import { createCheckinService } from './services/checkinService.js';
import { createEventService } from './services/eventService.js';
import { createWaitlistService } from './services/waitlistService.js';

import { createMaintenanceJob } from './jobs/maintenance.js';

import {
  AUTH_SECRET,
  TICKET_SECRET,
  DATABASE_PATH,
  PORT,
  BOOKING_HOLD_MS,
} from './config.js';

// The one place where the layers are wired together.
export function createTicketingServer({
  repository = createSqliteRepository(),
  paymentGateway = createMockPaymentGateway({
    storage: repository.findMockChargeById ? repository : undefined,
  }),
  authSecret = AUTH_SECRET ?? randomBytes(32).toString('hex'),
  ticketSecret = TICKET_SECRET,
  now = () => new Date(),
} = {}) {
  const eventService = createEventService({ repository });

  const authService = createAuthService({
    repository,
    authSecret,
    now,
  });

  // Create the waitlist service first because bookingService depends on it.
  const waitlistService = createWaitlistService({
    repository,
    now,
  });

  const bookingService = createBookingService({
    repository,
    paymentGateway,
    ticketSecret,
    now,
    onSeatsReleased: (tierId) => waitlistService.offerNext(tierId),
  });

  const checkinService = createCheckinService({
    repository,
    ticketSecret,
    now,
  });

  const router = registerApiRoutes(new Router(), {
    eventService,
    bookingService,
    waitlistService,
    authService,
    checkinService,
    authSecret,
    repository,
    now,
  });

  const server = createAppServer({ router, repository });

  // Expose the maintenance runner for the real server.
  server.runMaintenance = createMaintenanceJob({
    repository,
    waitlistService,
    now,
    bookingHoldMs: BOOKING_HOLD_MS,
  });

  return server;
}

// Validate production secrets before starting the real server.
export function validateProductionSecrets({
  authSecret,
  ticketSecret,
}) {
  if (typeof authSecret !== 'string' || authSecret.length < 16) {
    throw new Error(
      'AUTH_SECRET must be set to a random secret of at least 16 characters',
    );
  }

  if (typeof ticketSecret !== 'string' || ticketSecret.length < 32) {
    throw new Error(
      'TICKET_SECRET must be set to a random secret of at least 32 characters',
    );
  }

  if (authSecret === ticketSecret) {
    throw new Error(
      'AUTH_SECRET and TICKET_SECRET must be different',
    );
  }
}

// The real server keeps its data in a SQLite file.
export function startServer(port = PORT, databasePath = DATABASE_PATH) {
  validateProductionSecrets({
    authSecret: AUTH_SECRET,
    ticketSecret: TICKET_SECRET,
  });

  const repository = createSqliteRepository({ path: databasePath });
  const server = createTicketingServer({
    repository,
    authSecret: AUTH_SECRET,
    ticketSecret: TICKET_SECRET,
  });

  // Run maintenance once every minute.
  const maintenanceTimer = setInterval(() => {
    server.runMaintenance().catch((error) => {
      console.error('Maintenance job failed:', {
        name: error?.name ?? 'Error',
        code: error?.code ?? 'INTERNAL_ERROR',
      });
    });
  }, 60 * 1000);

  server.on('close', () => {
    clearInterval(maintenanceTimer);
    repository.close();
  });

  server.listen(port, () => {
    console.log(`Event ticketing server listening on port ${port}`);
    console.log(`Data is stored in ${databasePath}`);
  });

  const shutDown = () => server.close(() => process.exit(0));

  process.once('SIGINT', shutDown);
  process.once('SIGTERM', shutDown);

  return server;
}

// Start the server only when this file is executed directly.
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  startServer();
}

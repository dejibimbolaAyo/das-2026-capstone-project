import { randomBytes } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createAppServer } from './http/app.js';
import { Router } from './http/router.js';
import { registerApiRoutes } from './http/routes.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';
import { createSqliteRepository } from './repositories/sqlite.js';
import { createBookingService } from './services/bookingService.js';
import { createEventService } from './services/eventService.js';
import { AUTH_SECRET, DATABASE_PATH, PORT, TICKET_SECRET } from './config.js';
import { createAuthService } from './services/authService.js';
import { createCheckinService } from './services/checkinService.js';
import { createWaitlistService } from './services/waitlistService.js';
import { createMaintenance } from './jobs/maintenance.js';
import { createEventImageStorage } from './services/eventImageStorage.js';

function validateTicketSecret(ticketSecret, authSecret) {
  if (typeof ticketSecret !== 'string' || ticketSecret.length < 32) {
    throw new TypeError('TICKET_SECRET must be a stable random string of at least 32 characters');
  }
  if (ticketSecret === authSecret) {
    throw new TypeError('TICKET_SECRET must be different from AUTH_SECRET');
  }
}

// The one place where the layers are wired together. Tests call this too, and
// can pass in their own repository or payment gateway. With no repository, it
// uses an empty SQLite database in memory.
export function createTicketingServer({
  repository = createSqliteRepository(),
  paymentGateway = createMockPaymentGateway(),
  // The secret that signs login tokens. Tests pass their own.
  authSecret = AUTH_SECRET ?? randomBytes(32).toString('hex'),
  ticketSecret = TICKET_SECRET,
  imageStorage = createEventImageStorage(),
  frontendDirectory,
} = {}) {
  validateTicketSecret(ticketSecret, authSecret);
  const eventService = createEventService({ repository, imageStorage });
  const waitlistService = createWaitlistService({ repository });
  const bookingService = createBookingService({ repository, paymentGateway, ticketSecret, waitlistService });
  const authService = createAuthService({ repository, authSecret });
  const checkinService = createCheckinService({ repository, ticketSecret });
  const router = registerApiRoutes(new Router(), {
    eventService,
    bookingService,
    authService,
    checkinService,
    waitlistService,
    authSecret,
  });
  return createAppServer({ router, frontendDirectory });
}

// The server stores its data in a SQLite file at DATABASE_PATH.
export function startServer(port = PORT, databasePath = DATABASE_PATH) {
  validateTicketSecret(TICKET_SECRET, AUTH_SECRET);
  const repository = createSqliteRepository({ path: databasePath });
  const frontendDirectory = fileURLToPath(new URL('../event-ui/dist/', import.meta.url));
  const server = createTicketingServer({ repository, frontendDirectory });
  const waitlistService = createWaitlistService({ repository });
  const maintenance = createMaintenance({ repository, waitlistService });
  const maintenanceTimer = setInterval(() => maintenance.run().catch(() => {}), 30_000);
  maintenanceTimer.unref();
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

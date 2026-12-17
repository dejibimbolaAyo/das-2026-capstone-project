import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createAppServer } from './http/app.js';
import { Router } from './http/router.js';
import { registerApiRoutes } from './http/routes.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';
import { createSqliteRepository } from './repositories/sqlite.js';
import { createBookingService } from './services/bookingService.js';
import { createEventService } from './services/eventService.js';
import { AUTH_SECRET, DATABASE_PATH, PORT } from './config.js';
import { createAuthService } from './services/authService.js';
import { createTicketService } from './services/ticketService.js';
import { createCheckinService } from './services/checkinService.js';
import { runExpiry } from './lib/jobs.js';

// The one place where the layers are wired together. Tests call this too, and
// can pass in their own repository or payment gateway. With no repository, it
// uses an empty SQLite database in memory.
export function createTicketingServer({
  repository,
  paymentGateway,
  // The secret that signs login tokens. Tests pass their own.
  authSecret = AUTH_SECRET ?? randomBytes(32).toString('hex'),
  ticketSecret = process.env.TICKET_SECRET,
} = {}) {
  if (typeof ticketSecret !== 'string' || ticketSecret.length === 0) {
    throw new Error('TICKET_SECRET is required to start the ticketing server; set it in the environment.');
  }
  const activeRepository = repository ?? createSqliteRepository();
  const activePaymentGateway = paymentGateway ?? createMockPaymentGateway();
  const eventService = createEventService({ repository: activeRepository });
  const bookingService = createBookingService({ repository: activeRepository, paymentGateway: activePaymentGateway });
  const authService = createAuthService({ repository: activeRepository, authSecret });
  const ticketService = createTicketService({ repository: activeRepository, ticketSecret });
  const checkinService = createCheckinService({ repository: activeRepository, ticketSecret });
  const router = registerApiRoutes(new Router(), {
    eventService,
    bookingService,
    authService,
    ticketService,
    checkinService,
    authSecret,
  });
  const server = createAppServer({ router });
  const expiryTimer = setInterval(() => {
    void runExpiry(new Date(), { bookingService }).catch((error) => {
      console.error('Booking expiry job failed:', error);
    });
  }, 60_000);
  expiryTimer.unref();
  server.once('close', () => clearInterval(expiryTimer));
  return server;
}

// The real server keeps its data in a SQLite file, so it survives a restart.
export function startServer(port = PORT, databasePath = DATABASE_PATH) {
  const repository = createSqliteRepository({ path: databasePath });
  const server = createTicketingServer({ repository });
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

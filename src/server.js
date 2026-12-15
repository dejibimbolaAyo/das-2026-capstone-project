import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";
import { createAppServer } from "./http/app.js";
import { Router } from "./http/router.js";
import { registerApiRoutes } from "./http/routes.js";
import { createMockPaymentGateway } from "./lib/mockPaymentGateway.js";
import { createMemoryRepository } from "./repositories/memory.js";
import { createSqliteRepository } from "./repositories/sqlite.js";
import { createBookingService } from "./services/bookingService.js";
import { createEventService } from "./services/eventService.js";
import { createWaitlistService } from "./services/waitlistService.js";
import { createCheckinService } from "./services/checkinService.js";
import { AUTH_SECRET, TICKET_SECRET, DATABASE_PATH, PORT, IDENTITY_MODE } from "./config.js";
import { createAuthService } from "./services/authService.js";

// The one place where the layers are wired together. Tests call this too, and
// can pass in their own repository or payment gateway. With no repository, it
// uses an empty SQLite database in memory.
export function createTicketingServer({
  repository = createSqliteRepository(),
  paymentGateway = createMockPaymentGateway(),
  // The secret that signs login tokens. Tests pass their own.
  authSecret = AUTH_SECRET ?? randomBytes(32).toString("hex"),
  // The secret that signs QR ticket tokens. Tests pass their own.
  ticketSecret = TICKET_SECRET ?? randomBytes(32).toString("hex"),
  identityMode = 'bearer',
  now = () => new Date(),
  bookingService: suppliedBookingService,
  waitlistService: suppliedWaitlistService,
} = {}) {
  const eventService = createEventService({ repository });
  const waitlistService = suppliedWaitlistService ?? createWaitlistService({ repository, now });
  const bookingService = suppliedBookingService ?? createBookingService({ repository, paymentGateway, waitlistService, now });
  const authService = createAuthService({ repository, authSecret });
  const checkinService = createCheckinService({ repository, ticketSecret, now });
  const router = registerApiRoutes(new Router(), {
    eventService,
    bookingService,
    waitlistService,
    checkinService,
    authService,
    authSecret,
    identityMode,
  });
  return createAppServer({ router });
}

// The real server keeps its data in a SQLite file, so it survives a restart.
export function startServer(port = PORT, databasePath = DATABASE_PATH) {
  if (typeof AUTH_SECRET !== 'string' || AUTH_SECRET.length < 16) {
    throw new Error(
      'AUTH_SECRET must be set to a string of at least 16 characters before starting the server.',
    );
  }
   if (typeof TICKET_SECRET !== 'string' || TICKET_SECRET.length < 16) {
    throw new Error(
      'TICKET_SECRET must be set to a string of at least 16 characters before starting the server.',
    );
  }
  if (TICKET_SECRET === AUTH_SECRET) {
    throw new Error('TICKET_SECRET must be different from AUTH_SECRET.');
  }
  const repository = createSqliteRepository({ path: databasePath });
  const paymentGateway = createMockPaymentGateway();
  const waitlistService = createWaitlistService({ repository });
  const bookingService = createBookingService({ repository, paymentGateway, waitlistService });
  const server = createTicketingServer({
    repository,
    paymentGateway,
    bookingService,
    waitlistService,
    authSecret: AUTH_SECRET,
    ticketSecret: TICKET_SECRET,
    identityMode: IDENTITY_MODE,
  });
  let expiryRunInProgress = false;
  const runExpiry = async () => {
    if (expiryRunInProgress) return;
    expiryRunInProgress = true;

    try {
      await bookingService.expirePendingBookings();
      await waitlistService.expireOffers();
      await waitlistService.processOffers();
    } catch (error) {
      console.error('Booking and waitlist expiry maintenance failed:', error);
    } finally {
      expiryRunInProgress = false;
    }
  };

  void runExpiry();

  const expiryTimer = setInterval(() => {
    void runExpiry();
  }, 60_000);

  expiryTimer.unref?.();

  server.once("close", () => clearInterval(expiryTimer));
  server.on("close", () => repository.close());
  server.listen(port, () => {
    console.log(`Event ticketing server listening on port ${port}`);
    console.log(`Data is stored in ${databasePath}`);
  });

  const shutDown = () => server.close(() => process.exit(0));
  process.once("SIGINT", shutDown);
  process.once("SIGTERM", shutDown);
  return server;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  startServer();
}
// Build 4 starts with an in-memory repository and x-user-id identity.
export function startBuild4Server(port = PORT) {
  const repository = createMemoryRepository();
  const server = createTicketingServer({
    repository,
    identityMode: 'x-user-id',
  });

  server.on("close", () => repository.close());

  server.listen(port, () => {
    console.log(`Event ticketing server listening on port ${port}`);
    console.log("Data is stored in memory and resets when the server restarts.");
    console.log("Caller identity is provided through the x-user-id header.");
  });

  const shutDown = () => server.close(() => process.exit(0));
  process.once("SIGINT", shutDown);
  process.once("SIGTERM", shutDown);

  return server;
}


import { createMemoryRepository } from './repositories/memory.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';
import { createAuthService } from './services/authService.js';
import { createEventService } from './services/eventService.js';
import { createBookingService } from './services/bookingService.js';
import { registerRoutes } from './http/routes.js';

export function createRoutes({
  repo = createMemoryRepository(),
  payments = createMockPaymentGateway(),
} = {}) {
  const authService = createAuthService({ repo });
  const eventService = createEventService({ repo });
  const bookingService = createBookingService({ repo, payments });
  return (router) => registerRoutes(router, { authService, eventService, bookingService });
}
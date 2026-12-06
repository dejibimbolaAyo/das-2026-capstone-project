// Build 4: the one place where the layers are wired together.
// Services receive the repository and the payment gateway as arguments; they do
// not import them. That is what lets Build 5 swap in a different repository.

import { createMemoryRepository } from './repositories/memory.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';
import { createEventService } from './services/eventService.js';
import { createBookingService } from './services/bookingService.js';
import { registerRoutes } from './http/routes.js';

export function createRoutes({
  repo = createMemoryRepository(),
  payments = createMockPaymentGateway(),
} = {}) {
  const eventService = createEventService({ repo });
  const bookingService = createBookingService({ repo, payments });
  return (router) => registerRoutes(router, { eventService, bookingService });
}
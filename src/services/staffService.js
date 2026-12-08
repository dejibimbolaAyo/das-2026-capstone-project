// Which staff may check people in at which event. Only the organizer of an
// event assigns staff to it.

import { DomainError } from '../domain/errors.js';
import { requireText } from '../domain/validation.js';
import { systemClock } from '../lib/clock.js';
import { requireActor } from './eventService.js';

const toPublicStaff = ({ id, name, email }) => ({ id, name, email });
const toPublicEvent = ({ id, title, city, venue, startsAt }) => ({ id, title, city, venue, startsAt });

export function createStaffService({ repository, clock = systemClock }) {
  async function getOwnEvent(organizerId, eventId) {
    const event = await repository.findEvent(eventId);
    if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
    if (event.organizerId !== organizerId) {
      throw new DomainError('FORBIDDEN', 'Only the organizer of this event can manage its staff');
    }
    return event;
  }

  return {
    // Assigning someone who is already assigned changes nothing.
    async assign(actorId, eventId, input) {
      const event = await getOwnEvent(requireActor(actorId), eventId);
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new DomainError('VALIDATION', 'Request body must be a JSON object');
      }
      const email = requireText(input.email, 'email').toLowerCase();

      const user = await repository.findUserByEmail(email);
      if (!user || user.role !== 'staff') {
        throw new DomainError('NOT_FOUND', 'No staff account has that email');
      }
      await repository.assignStaff({ eventId: event.id, userId: user.id, assignedAt: clock.now().toISOString() });
      return toPublicStaff(user);
    },

    async listForEvent(actorId, eventId) {
      const event = await getOwnEvent(requireActor(actorId), eventId);
      return (await repository.listStaffForEvent(event.id)).map(toPublicStaff);
    },

    // The events a staff member may check people in at.
    async listAssignments(actorId) {
      return (await repository.listEventsForStaff(requireActor(actorId))).map(toPublicEvent);
    },
  };
}

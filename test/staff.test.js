// Assigning staff to events: only the organizer of an event, only real staff accounts.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, REPOSITORIES } from './support/world.js';

for (const [name, makeRepository] of Object.entries(REPOSITORIES)) {
  describe(`staff assignment (${name} repository)`, () => {
    async function worldWithStaff() {
      const world = await createWorld(makeRepository);
      const staff = await world.addStaff('sam', { eventId: null });
      return { world, staff };
    }

    it('assigns a staff account by email and lists it', async () => {
      const { world, staff } = await worldWithStaff();

      const assigned = await world.staffService.assign('org-1', world.event.id, { email: staff.email });

      assert.deepEqual(assigned, { id: 'sam', name: 'sam', email: 'sam@example.com' });
      assert.deepEqual(await world.staffService.listForEvent('org-1', world.event.id), [assigned]);
    });

    it('matches the email whatever its capital letters', async () => {
      const { world } = await worldWithStaff();

      await assert.doesNotReject(world.staffService.assign('org-1', world.event.id, { email: ' SAM@Example.COM ' }));
    });

    it('does nothing when the same person is assigned twice', async () => {
      const { world, staff } = await worldWithStaff();

      await world.staffService.assign('org-1', world.event.id, { email: staff.email });
      await world.staffService.assign('org-1', world.event.id, { email: staff.email });

      assert.equal((await world.staffService.listForEvent('org-1', world.event.id)).length, 1);
    });

    it('refuses an email that is not a staff account', async () => {
      const world = await createWorld(makeRepository);
      await world.repository.insertUser({ id: 'ada', name: 'Ada', email: 'ada@example.com', role: 'attendee', passwordHash: 'x' });

      await assert.rejects(world.staffService.assign('org-1', world.event.id, { email: 'ada@example.com' }), { code: 'NOT_FOUND' });
      await assert.rejects(world.staffService.assign('org-1', world.event.id, { email: 'nobody@example.com' }), { code: 'NOT_FOUND' });
    });

    it('refuses a missing email', async () => {
      const world = await createWorld(makeRepository);

      await assert.rejects(world.staffService.assign('org-1', world.event.id, {}), { code: 'VALIDATION' });
      await assert.rejects(world.staffService.assign('org-1', world.event.id, null), { code: 'VALIDATION' });
    });

    it("lets only the event's own organizer manage its staff", async () => {
      const { world, staff } = await worldWithStaff();

      await assert.rejects(world.staffService.assign('org-2', world.event.id, { email: staff.email }), { code: 'FORBIDDEN' });
      await assert.rejects(world.staffService.listForEvent('org-2', world.event.id), { code: 'FORBIDDEN' });
      await assert.rejects(world.staffService.assign('org-1', 'no-such-event', { email: staff.email }), { code: 'NOT_FOUND' });
    });

    it('lists the events a staff member is assigned to, and no others', async () => {
      const { world, staff } = await worldWithStaff();
      const other = await world.eventService.createEvent('org-1', { title: 'Other', city: 'Abuja', startsAt: world.event.startsAt });
      await world.staffService.assign('org-1', other.id, { email: staff.email });

      const events = await world.staffService.listAssignments(staff.id);
      assert.deepEqual(events.map((event) => event.title), ['Other']);
      assert.deepEqual(await world.staffService.listAssignments('someone-else'), []);
    });
  });
}

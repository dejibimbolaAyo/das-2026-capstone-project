// S14 and S15: tickets, staff check-in, and rejecting forged and repeated scans.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { signTicket, verifyTicket } from '../src/lib/ticketToken.js';
import { createWorld, DAY_MS, EVENT_STARTS_AT, MINUTE_MS, REPOSITORIES, TICKET_SECRET } from './support/world.js';

for (const [name, makeRepository] of Object.entries(REPOSITORIES)) {
  describe(`S14: tickets and check-in (${name} repository)`, () => {
    async function setUp() {
      const world = await createWorld(makeRepository);
      const staff = await world.addStaff('sam');
      const { booking, token } = await world.paidTicket('ada', 2);
      const scan = (overrides = {}) =>
        world.checkinService.checkIn(staff.id, { token, eventId: world.event.id, ...overrides });
      return { world, staff, booking, token, scan };
    }

    describe('the ticket', () => {
      it('is a signed token for the booking, the same every time', async () => {
        const { world, booking, token } = await setUp();

        assert.equal(verifyTicket(token, TICKET_SECRET).reference, booking.reference);
        assert.deepEqual(await world.checkinService.issueTicket('ada', booking.reference), {
          reference: booking.reference,
          token,
        });
      });

      it('is given only for a paid booking', async () => {
        const world = await createWorld(makeRepository);
        const pending = await world.book('ada');

        await assert.rejects(world.checkinService.issueTicket('ada', pending.reference), { code: 'INVALID_STATE' });
        await world.bookingService.cancel('ada', pending.reference);
        await assert.rejects(world.checkinService.issueTicket('ada', pending.reference), { code: 'INVALID_STATE' });
      });

      it('is given only to the person who made the booking', async () => {
        const { world, booking } = await setUp();

        await assert.rejects(world.checkinService.issueTicket('bayo', booking.reference), { code: 'FORBIDDEN' });
        await assert.rejects(world.checkinService.issueTicket('ada', 'NOPE2345'), { code: 'NOT_FOUND' });
      });
    });

    describe('admitting someone', () => {
      it('checks a paid booking in and records the time', async () => {
        const { world, booking, scan } = await setUp();
        world.clock.advance(5 * MINUTE_MS);

        const admitted = await scan();

        assert.equal(admitted.reference, booking.reference);
        assert.equal(admitted.quantity, 2);
        assert.equal(admitted.tierName, 'General');
        assert.equal(admitted.checkedInAt, world.clock.now().toISOString());
        const saved = await world.bookingService.getBooking('ada', booking.reference);
        assert.equal(saved.status, 'checked_in');
        assert.equal(saved.checkedInAt, admitted.checkedInAt);
      });

      it('rejects a code for a different event', async () => {
        const { world, staff, scan } = await setUp();
        const other = await world.eventService.createEvent('org-1', { title: 'Other', city: 'Abuja', startsAt: EVENT_STARTS_AT });
        await world.staffService.assign('org-1', other.id, { email: staff.email });

        await assert.rejects(scan({ eventId: other.id }), { code: 'WRONG_EVENT' });
        assert.equal((await world.bookingService.getBooking('ada', (await scan()).reference)).status, 'checked_in');
      });

      it('rejects staff who are not assigned to the event, before reading the code', async () => {
        const { world, token } = await setUp();
        const outsider = await world.addStaff('outsider', { eventId: null });

        await assert.rejects(
          world.checkinService.checkIn(outsider.id, { token, eventId: world.event.id }),
          { code: 'FORBIDDEN' },
        );
        await assert.rejects(
          world.checkinService.checkIn(outsider.id, { token: 'forged', eventId: world.event.id }),
          { code: 'FORBIDDEN' },
        );
      });

      it('needs a token and an event', async () => {
        const { world, staff } = await setUp();

        await assert.rejects(world.checkinService.checkIn(staff.id, { eventId: world.event.id }), { code: 'VALIDATION' });
        await assert.rejects(world.checkinService.checkIn(staff.id, { token: 'x' }), { code: 'VALIDATION' });
        await assert.rejects(world.checkinService.checkIn(staff.id, null), { code: 'VALIDATION' });
      });
    });
  });

  describe(`S15: forged and repeated scans (${name} repository)`, () => {
    async function setUp() {
      const world = await createWorld(makeRepository);
      const staff = await world.addStaff('sam');
      const { booking, token } = await world.paidTicket('ada');
      const scan = (overrides = {}) =>
        world.checkinService.checkIn(staff.id, { token, eventId: world.event.id, ...overrides });
      return { world, staff, booking, token, scan };
    }

    it('rejects a code that was edited, made up or signed with another secret', async () => {
      const { booking, token, scan } = await setUp();
      const [version, , seconds, signature] = token.split('.');
      const forgeries = [
        [version, 'ZZZZ9999', seconds, signature].join('.'),
        `${token.slice(0, -2)}xx`,
        'made-up-code',
        signTicket({ reference: booking.reference, issuedAt: new Date() }, 'a-different-secret-entirely'),
        signTicket({ reference: 'NOPE2345', issuedAt: new Date() }, TICKET_SECRET),
      ];

      for (const forged of forgeries) await assert.rejects(scan({ token: forged }), { code: 'INVALID_TICKET' });
      assert.equal((await scan()).reference, booking.reference);
    });

    it('rejects a code that was already used and says when it was first used', async () => {
      const { world, scan } = await setUp();
      const first = await scan();
      world.clock.advance(10 * MINUTE_MS);

      await assert.rejects(scan(), (error) => {
        assert.equal(error.code, 'ALREADY_CHECKED_IN');
        assert.ok(error.message.includes(first.checkedInAt), error.message);
        return true;
      });
    });

    it('rejects the code of a refunded booking', async () => {
      const { world, booking, scan } = await setUp();
      world.clock.set(Date.parse(EVENT_STARTS_AT) - 10 * DAY_MS);
      await world.bookingService.cancel('ada', booking.reference);

      await assert.rejects(scan(), { code: 'TICKET_CANCELLED' });
    });

    it('rejects the code of a booking cancelled with no refund', async () => {
      const { world, booking, scan } = await setUp();
      world.clock.set(Date.parse(EVENT_STARTS_AT) - DAY_MS);
      assert.equal((await world.bookingService.cancel('ada', booking.reference)).status, 'cancelled');

      await assert.rejects(scan(), { code: 'TICKET_CANCELLED' });
    });

    it('rejects a correctly signed code for a booking that was never paid', async () => {
      const { world, scan } = await setUp();
      const pending = await world.book('bayo');
      const token = signTicket({ reference: pending.reference, issuedAt: world.clock.now() }, TICKET_SECRET);

      await assert.rejects(scan({ token }), { code: 'INVALID_STATE' });
    });

    it('admits exactly one person when many staff scan the same code at the same moment', async () => {
      const { world, token } = await setUp();
      const team = await Promise.all(['s1', 's2', 's3'].map((id) => world.addStaff(id)));

      const results = await Promise.allSettled(
        Array.from({ length: 20 }, (_, i) =>
          world.checkinService.checkIn(team[i % team.length].id, { token, eventId: world.event.id }),
        ),
      );

      assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
      for (const result of results.filter((entry) => entry.status === 'rejected')) {
        assert.equal(result.reason.code, 'ALREADY_CHECKED_IN');
      }
    });

    it('does not allow a checked-in booking to be cancelled and refunded afterwards', async () => {
      const { world, booking, scan } = await setUp();
      await scan();
      world.clock.set(Date.parse(EVENT_STARTS_AT) - 10 * DAY_MS);

      await assert.rejects(world.bookingService.cancel('ada', booking.reference), { code: 'INVALID_TRANSITION' });
      assert.equal(world.paymentGateway.refundCount, 0);
    });
  });
}

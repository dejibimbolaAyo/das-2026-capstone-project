
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/http/app.js';
import { createMemoryRepository } from '../src/repositories/memory.js';

async function withServer(run, { paymentGateway } = {}) {
  const repository = createMemoryRepository();
  const server = createApp({ repository, paymentGateway });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));

  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

// Create a user and obtain an authentication token
async function createAuthUser(baseUrl, role, email) {
  const signupResponse = await fetch(`${baseUrl}/api/auth/signup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email,
      password: 'password123',
      role,
    }),
  });

  assert.equal(signupResponse.status, 201);

  const loginResponse = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email,
      password: 'password123',
    }),
  });

  assert.equal(loginResponse.status, 200);

  const result = await loginResponse.json();

  return {
    user: result.user,
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${result.token}`,
    },
  };
}

// Create an event, add a ticket tier and publish it
async function createPublishedEvent(baseUrl) {
  const organizer = await createAuthUser(
    baseUrl,
    'organizer',
    'organizer@example.com'
  );

  const headers = organizer.headers;

  const eventResponse = await fetch(`${baseUrl}/api/events`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      title: 'Tech Conference',
      city: 'Abuja',
      venue: 'Conference Centre',
      startsAt: '2027-05-15T10:00:00.000Z',
    }),
  });

  assert.equal(eventResponse.status, 201);
  const event = await eventResponse.json();

  const tierResponse = await fetch(`${baseUrl}/api/events/${event.id}/tiers`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      name: 'Regular',
      priceCents: 500000,
      capacity: 10,
    }),
  });

  assert.equal(tierResponse.status, 201);
  const tier = await tierResponse.json();

  const publishResponse = await fetch(
    `${baseUrl}/api/events/${event.id}/publish`,
    { method: 'POST', headers },
  );

  assert.equal(publishResponse.status, 200);

  return { event, tier, organizer };
}

// Authentication tests
test('protected routes reject requests without an authentication token', async () => {
  await withServer(async baseUrl => {
    const response = await fetch(`${baseUrl}/api/events`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Tech Conference',
        city: 'Abuja',
        venue: 'Conference Centre',
        startsAt: '2027-05-15T10:00:00.000Z',
      }),
    });

    assert.equal(response.status, 401);

    const error = await response.json();
    assert.equal(error.error.code, 'UNAUTHENTICATED');
  });
});

// Event tests
test('POST /api/events creates an event', async () => {
  await withServer(async baseUrl => {
    const organizer = await createAuthUser(
      baseUrl,
      'organizer',
      'event-organizer@example.com'
    );

    const response = await fetch(`${baseUrl}/api/events`, {
      method: 'POST',
      headers: organizer.headers,
      body: JSON.stringify({
        title: 'Tech Conference',
        city: 'Abuja',
        venue: 'Conference Centre',
        startsAt: '2027-05-15T10:00:00.000Z',
      }),
    });

    assert.equal(response.status, 201);

    const event = await response.json();

    assert.equal(event.title, 'Tech Conference');
    assert.equal(event.organizerId, organizer.user.id);
  });
});

test('events can be created, given a tier and published', async () => {
  await withServer(async baseUrl => {
    const { event, tier } = await createPublishedEvent(baseUrl);

    assert.ok(event.id);
    assert.equal(tier.name, 'Regular');

    const response = await fetch(`${baseUrl}/api/events`);
    assert.equal(response.status, 200);

    const events = await response.json();
    assert.equal(events.length, 1);
    assert.equal(events[0].title, 'Tech Conference');
  });
});

test('unpublishing an event hides it from the public event list', async () => {
  await withServer(async baseUrl => {
    const { event, organizer } = await createPublishedEvent(baseUrl);

    const unpublishResponse = await fetch(
      `${baseUrl}/api/events/${event.id}/unpublish`,
      {
        method: 'POST',
        headers: organizer.headers,
      },
    );

    assert.equal(unpublishResponse.status, 200);

    const unpublishedEvent = await unpublishResponse.json();
    assert.equal(unpublishedEvent.status, 'draft');

    const listResponse = await fetch(`${baseUrl}/api/events`);
    assert.equal(listResponse.status, 200);

    const events = await listResponse.json();
    assert.equal(events.length, 0);
  });
});

// Booking tests
test('POST /api/bookings creates a pending booking', async () => {
  await withServer(async baseUrl => {
    const { tier } = await createPublishedEvent(baseUrl);

    const attendee = await createAuthUser(
      baseUrl,
      'attendee',
      'attendee@example.com'
    );

    const response = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: attendee.headers,
      body: JSON.stringify({
        tierId: tier.id,
        quantity: 2,
      }),
    });

    assert.equal(response.status, 201);
    const booking = await response.json();

    assert.equal(booking.status, 'pending');
    assert.equal(booking.quantity, 2);
    assert.equal(booking.userId, attendee.user.id);
    assert.ok(booking.reference);
  });
});

test('successful payment changes a pending booking to paid', async () => {
  await withServer(async baseUrl => {
    const { tier } = await createPublishedEvent(baseUrl);

    const attendee = await createAuthUser(
      baseUrl,
      'attendee',
      'payment@example.com'
    );

    const bookingResponse = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: attendee.headers,
      body: JSON.stringify({ tierId: tier.id, quantity: 1 }),
    });

    const booking = await bookingResponse.json();

    const paymentResponse = await fetch(
      `${baseUrl}/api/bookings/${booking.reference}/pay`,
      {
        method: 'POST',
        headers: attendee.headers,
        body: JSON.stringify({}),
      },
    );

    assert.equal(paymentResponse.status, 200);
    const paidBooking = await paymentResponse.json();
    assert.equal(paidBooking.status, 'paid');
  });
});

test('an already-paid booking cannot be paid for again', async () => {
  await withServer(async baseUrl => {
    const { tier } = await createPublishedEvent(baseUrl);

    const attendee = await createAuthUser(
      baseUrl,
      'attendee',
      'double-payment@example.com'
    );

    const bookingResponse = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: attendee.headers,
      body: JSON.stringify({ tierId: tier.id, quantity: 1 }),
    });

    const booking = await bookingResponse.json();

    const paymentUrl = `${baseUrl}/api/bookings/${booking.reference}/pay`;

    const firstPayment = await fetch(paymentUrl, {
      method: 'POST',
      headers: attendee.headers,
      body: JSON.stringify({}),
    });

    assert.equal(firstPayment.status, 200);

    const secondPayment = await fetch(paymentUrl, {
      method: 'POST',
      headers: attendee.headers,
      body: JSON.stringify({}),
    });

    assert.equal(secondPayment.status, 409);

    const error = await secondPayment.json();
    assert.equal(error.error.code, 'INVALID_TRANSITION');
  });
});

test('a user cannot pay for another user’s booking', async () => {
  await withServer(async baseUrl => {
    const { tier } = await createPublishedEvent(baseUrl);

    const attendee1 = await createAuthUser(
      baseUrl,
      'attendee',
      'attendee1@example.com'
    );

    const attendee2 = await createAuthUser(
      baseUrl,
      'attendee',
      'attendee2@example.com'
    );

    const bookingResponse = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: attendee1.headers,
      body: JSON.stringify({ tierId: tier.id, quantity: 1 }),
    });

    const booking = await bookingResponse.json();

    const paymentResponse = await fetch(
      `${baseUrl}/api/bookings/${booking.reference}/pay`,
      {
        method: 'POST',
        headers: attendee2.headers,
        body: JSON.stringify({}),
      },
    );

    assert.equal(paymentResponse.status, 404);

    const error = await paymentResponse.json();
    assert.equal(error.error.code, 'NOT_FOUND');
  });
});

test('declined payment leaves the booking pending', async () => {
  await withServer(async baseUrl => {
    const { tier } = await createPublishedEvent(baseUrl);

    const attendee = await createAuthUser(
      baseUrl,
      'attendee',
      'declined-payment@example.com'
    );

    const bookingResponse = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: attendee.headers,
      body: JSON.stringify({ tierId: tier.id, quantity: 1 }),
    });

    const booking = await bookingResponse.json();

    const paymentResponse = await fetch(
      `${baseUrl}/api/bookings/${booking.reference}/pay`,
      {
        method: 'POST',
        headers: attendee.headers,
        body: JSON.stringify({ decline: true }),
      },
    );

    assert.equal(paymentResponse.status, 402);

    const error = await paymentResponse.json();
    assert.equal(error.error.code, 'PAYMENT_DECLINED');

    const retryResponse = await fetch(
      `${baseUrl}/api/bookings/${booking.reference}/pay`,
      {
        method: 'POST',
        headers: attendee.headers,
        body: JSON.stringify({}),
      },
    );

    assert.equal(retryResponse.status, 200);
    assert.equal((await retryResponse.json()).status, 'paid');
  });
});

test('a booking can be cancelled before payment', async () => {
  await withServer(async baseUrl => {
    const { tier } = await createPublishedEvent(baseUrl);

    const attendee = await createAuthUser(
      baseUrl,
      'attendee',
      'cancel-booking@example.com'
    );

    const bookingResponse = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: attendee.headers,
      body: JSON.stringify({ tierId: tier.id, quantity: 1 }),
    });

    assert.equal(bookingResponse.status, 201);
    const booking = await bookingResponse.json();

    const cancelResponse = await fetch(
      `${baseUrl}/api/bookings/${booking.reference}/cancel`,
      {
        method: 'POST',
        headers: attendee.headers,
      },
    );

    assert.equal(cancelResponse.status, 200);
    assert.equal((await cancelResponse.json()).status, 'cancelled');
  });
});


test('a paid booking can be cancelled and refunded', async () => {
  await withServer(async baseUrl => {
    const { tier } = await createPublishedEvent(baseUrl);

    const attendee = await createAuthUser(
      baseUrl,
      'attendee',
      'paid-booking@example.com'
    );

    const bookingResponse = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: attendee.headers,
      body: JSON.stringify({ tierId: tier.id, quantity: 1 }),
    });

    const booking = await bookingResponse.json();

    const paymentResponse = await fetch(
      `${baseUrl}/api/bookings/${booking.reference}/pay`,
      {
        method: 'POST',
        headers: attendee.headers,
        body: JSON.stringify({}),
      },
    );

    assert.equal(paymentResponse.status, 200);
    assert.equal((await paymentResponse.json()).status, 'paid');

    const cancelResponse = await fetch(
      `${baseUrl}/api/bookings/${booking.reference}/cancel`,
      {
        method: 'POST',
        headers: attendee.headers,
      },
    );

    assert.equal(cancelResponse.status, 200);

    const cancelledBooking = await cancelResponse.json();

    assert.equal(cancelledBooking.status, 'refunded');
    assert.ok(Number.isInteger(cancelledBooking.refundCents));
    assert.ok(cancelledBooking.refundCents >= 0);
    assert.ok(cancelledBooking.refundReference);
  });
});


test('a cancelled booking cannot be paid for', async () => {
  await withServer(async baseUrl => {
    const { tier } = await createPublishedEvent(baseUrl);

    const attendee = await createAuthUser(
      baseUrl,
      'attendee',
      'cancelled-booking@example.com'
    );

    const bookingResponse = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: attendee.headers,
      body: JSON.stringify({ tierId: tier.id, quantity: 1 }),
    });

    const booking = await bookingResponse.json();

    const cancelResponse = await fetch(
      `${baseUrl}/api/bookings/${booking.reference}/cancel`,
      {
        method: 'POST',
        headers: attendee.headers,
      },
    );

    assert.equal(cancelResponse.status, 200);

    const paymentResponse = await fetch(
      `${baseUrl}/api/bookings/${booking.reference}/pay`,
      {
        method: 'POST',
        headers: attendee.headers,
        body: JSON.stringify({}),
      },
    );

    assert.equal(paymentResponse.status, 409);

    const error = await paymentResponse.json();
    assert.equal(error.error.code, 'INVALID_TRANSITION');
  });
});

test('an already-paid booking does not trigger a second gateway charge', async () => {
  let chargeCount = 0;

  const paymentGateway = {
    async charge() {
      chargeCount += 1;
      return { status: 'succeeded' };
    },
  };

  await withServer(async baseUrl => {
    const { tier } = await createPublishedEvent(baseUrl);

    const attendee = await createAuthUser(
      baseUrl,
      'attendee',
      'gateway-booking@example.com'
    );

    const bookingResponse = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: attendee.headers,
      body: JSON.stringify({ tierId: tier.id, quantity: 1 }),
    });

    const booking = await bookingResponse.json();

    const paymentUrl = `${baseUrl}/api/bookings/${booking.reference}/pay`;

    const firstPayment = await fetch(paymentUrl, {
      method: 'POST',
      headers: attendee.headers,
      body: JSON.stringify({}),
    });

    assert.equal(firstPayment.status, 200);
    assert.equal(chargeCount, 1);

    const secondPayment = await fetch(paymentUrl, {
      method: 'POST',
      headers: attendee.headers,
      body: JSON.stringify({}),
    });

    assert.equal(secondPayment.status, 409);
    assert.equal(chargeCount, 1);
  }, { paymentGateway });
});

async function createPaidTicket(baseUrl, email) {
  const { event, tier } = await createPublishedEvent(baseUrl);
  const attendee = await createAuthUser(baseUrl, 'attendee', email);

  const bookingResponse = await fetch(`${baseUrl}/api/bookings`, {
    method: 'POST',
    headers: attendee.headers,
    body: JSON.stringify({ tierId: tier.id, quantity: 1 }),
  });

  const booking = await bookingResponse.json();

  const paymentResponse = await fetch(
    `${baseUrl}/api/bookings/${booking.reference}/pay`,
    {
      method: 'POST',
      headers: attendee.headers,
      body: JSON.stringify({}),
    }
  );

  assert.equal(paymentResponse.status, 200);

  const paidBooking = await paymentResponse.json();

  return { event, attendee, booking, paidBooking };
}

test('staff can check in a paid ticket for the correct event', async () => {
  await withServer(async baseUrl => {
    const staff = await createAuthUser(
      baseUrl, 'staff', 'checkin-staff@example.com'
    );

    const { event, paidBooking } = await createPaidTicket(
      baseUrl, 'checkin-attendee@example.com'
    );

    const response = await fetch(`${baseUrl}/api/checkin`, {
      method: 'POST',
      headers: staff.headers,
      body: JSON.stringify({
        eventId: event.id,
        token: paidBooking.ticketToken,
      }),
    });

    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.success, true);
    assert.ok(result.checkedInAt);
  });
});

test('check-in rejects a ticket belonging to another event', async () => {
  await withServer(async baseUrl => {
    const staff = await createAuthUser(
      baseUrl, 'staff', 'wrong-event-staff@example.com'
    );

    const { paidBooking } = await createPaidTicket(
      baseUrl, 'wrong-event-attendee@example.com'
    );

    const response = await fetch(`${baseUrl}/api/checkin`, {
      method: 'POST',
      headers: staff.headers,
      body: JSON.stringify({
        eventId: 'another-event-id',
        token: paidBooking.ticketToken,
      }),
    });

    assert.notEqual(response.status, 200);
    const result = await response.json();
    assert.equal(result.error.code, 'WRONG_EVENT');
  });
});

test('check-in rejects forged ticket tokens', async () => {
  await withServer(async baseUrl => {
    const staff = await createAuthUser(
      baseUrl, 'staff', 'forged-staff@example.com'
    );

    const response = await fetch(`${baseUrl}/api/checkin`, {
      method: 'POST',
      headers: staff.headers,
      body: JSON.stringify({
        eventId: 'some-event',
        token: 'this-is-a-forged-ticket-token',
      }),
    });

    assert.notEqual(response.status, 200);
  });
});

test('attendees cannot use the staff check-in endpoint', async () => {
  await withServer(async baseUrl => {
    const attendee = await createAuthUser(
      baseUrl, 'attendee', 'checkin-forbidden@example.com'
    );

    const response = await fetch(`${baseUrl}/api/checkin`, {
      method: 'POST',
      headers: attendee.headers,
      body: JSON.stringify({
        eventId: 'some-event',
        token: 'fake-token',
      }),
    });

    assert.equal(response.status, 403);
  });
});

test('a cancelled or refunded ticket cannot be checked in', async () => {
  await withServer(async baseUrl => {
    const staff = await createAuthUser(
      baseUrl, 'staff', 'cancelled-checkin-staff@example.com'
    );

    const { event, attendee, booking, paidBooking } =
      await createPaidTicket(
        baseUrl, 'cancelled-checkin-attendee@example.com'
      );

    const cancelResponse = await fetch(
      `${baseUrl}/api/bookings/${booking.reference}/cancel`,
      {
        method: 'POST',
        headers: attendee.headers,
      }
    );

    assert.equal(cancelResponse.status, 200);

    const response = await fetch(`${baseUrl}/api/checkin`, {
      method: 'POST',
      headers: staff.headers,
      body: JSON.stringify({
        eventId: event.id,
        token: paidBooking.ticketToken,
      }),
    });

    assert.notEqual(response.status, 200);
  });
});

test('two simultaneous scans admit exactly one staff request', async () => {
  await withServer(async baseUrl => {
    const staff = await createAuthUser(
      baseUrl, 'staff', 'simultaneous-staff@example.com'
    );

    const { event, paidBooking } = await createPaidTicket(
      baseUrl, 'simultaneous-attendee@example.com'
    );

    const scan = () => fetch(`${baseUrl}/api/checkin`, {
      method: 'POST',
      headers: staff.headers,
      body: JSON.stringify({
        eventId: event.id,
        token: paidBooking.ticketToken,
      }),
    });

    const responses = await Promise.all([scan(), scan()]);

    const successfulScans = responses.filter(
      response => response.status === 200
    );

    assert.equal(successfulScans.length, 1);
  });
});

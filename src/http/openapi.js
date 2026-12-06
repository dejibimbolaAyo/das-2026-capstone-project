// The API description in OpenAPI 3.1 format, served at GET /openapi.json.
// public/docs.html turns it into the readable docs at /docs.html.
// When you add or change a route in routes.js, change it here too:
// test/openapi.test.js fails if a documented route does not exist.

const json = (schema) => ({ content: { 'application/json': { schema } } });
const ref = (name) => ({ $ref: `#/components/schemas/${name}` });

const errorResponse = (description, codes) => ({
  description: `${description} Possible codes: ${codes.map((code) => `\`${code}\``).join(', ')}.`,
  ...json(ref('Error')),
});

// Calls that need a logged-in user. Log in at POST /api/auth/login, then send the token as a bearer token.
const asUser = [{ BearerAuth: [] }];
const anyone = [];
const eventIdParam = { name: 'id', in: 'path', required: true, description: 'Event id', schema: { type: 'string' } };
const referenceParam = {
  name: 'reference',
  in: 'path',
  required: true,
  description: 'Booking reference, for example `A4WMMBBT`',
  schema: { type: 'string' },
};

const errors = {
  validation: errorResponse('The input is missing or wrong.', ['VALIDATION', 'INVALID_JSON']),
  unauthenticated: errorResponse('No token, or the token is edited or expired.', ['UNAUTHENTICATED']),
  forbidden: errorResponse('Your role is not allowed to do this, or the thing is not yours.', ['FORBIDDEN']),
  notFound: errorResponse('It does not exist (or is a draft you cannot see).', ['NOT_FOUND']),
  rateLimited: errorResponse('Too many attempts from this address. The `Retry-After` header says how many seconds to wait.', [
    'RATE_LIMITED',
  ]),
};

export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'Event Ticketing API',
    version: '0.9.0',
    description: [
      'The Build 4 API: create events and ticket tiers, publish them, search, book, pay with a mock card and cancel.',
      '',
      'Since Build 5, data is stored in **SQLite** (`data/ticketing.db`) and survives a restart. When many people book the last seats at the same moment, exactly enough of them succeed and the rest get `SOLD_OUT`.',
      '',
      '**Who you are.** Sign up or log in to get a token, then send `Authorization: Bearer <token>`. There are three roles: `attendee` (books and pays), `organizer` (creates and publishes events) and `staff`. The server checks the role on every call.',
      '',
      '**Money** is always a whole number of the smallest unit (kobo or cents): `500000` is 5,000.00.',
      '',
      '**Errors** always have the same shape: `{ "error": { "code": "SOLD_OUT", "message": "..." } }`.',
    ].join('\n'),
  },
  servers: [{ url: '/', description: 'This server' }],
  tags: [
    { name: 'Accounts', description: 'Sign up, log in and say who you are.' },
    { name: 'Events', description: 'Organizers create and publish events. Anyone can search published ones.' },
    { name: 'Bookings', description: 'Attendees book, pay and cancel. Only the person who made a booking can see or change it.' },
    { name: 'Check-in', description: 'Tickets with a signed QR token, and assigned staff scanning them at the door.' },
    { name: 'Staff', description: 'Organizers assign staff to their events. Staff see the events they are assigned to.' },
    { name: 'Waitlist', description: 'Attendees join the line for a sold-out tier and accept offers of freed seats.' },
    { name: 'System' },
  ],
  paths: {
    '/health': {
      get: {
        tags: ['System'],
        summary: 'Health check',
        operationId: 'health',
        security: anyone,
        responses: { 200: { description: 'The server is up.', ...json({ type: 'object', properties: { status: { const: 'ok' } } }) } },
      },
    },
    '/api/auth/signup': {
      post: {
        tags: ['Accounts'],
        summary: 'Sign up',
        description: 'Creates an account and returns a token. The password is stored only as a hash. (S01)',
        operationId: 'signup',
        security: anyone,
        requestBody: { required: true, ...json(ref('NewAccount')) },
        responses: {
          201: { description: 'The new user and a signed token.', ...json(ref('AuthResult')) },
          400: errors.validation,
          409: errorResponse('That email is already registered.', ['EMAIL_TAKEN']),
        },
      },
    },
    '/api/auth/login': {
      post: {
        tags: ['Accounts'],
        summary: 'Log in',
        description: 'A wrong password and an unknown email give the same error, so the form cannot be used to find out who has an account. (S01)',
        operationId: 'login',
        security: anyone,
        requestBody: { required: true, ...json(ref('Credentials')) },
        responses: {
          200: { description: 'The user and a signed token.', ...json(ref('AuthResult')) },
          401: errorResponse('Wrong email or password.', ['INVALID_CREDENTIALS']),
          429: errors.rateLimited,
        },
      },
    },
    '/api/auth/me': {
      get: {
        tags: ['Accounts'],
        summary: 'Who am I',
        operationId: 'me',
        security: asUser,
        responses: { 200: { description: 'The logged-in user.', ...json(ref('User')) }, 401: errors.unauthenticated },
      },
    },
    '/api/my/events': {
      get: {
        tags: ['Events'],
        summary: 'My events',
        description: 'The organizer\'s own events, drafts included, newest first, one page at a time.',
        operationId: 'listMyEvents',
        security: asUser,
        parameters: [
          { name: 'limit', in: 'query', description: 'How many events to return. At most 100.', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
          { name: 'offset', in: 'query', description: 'How many to skip, for the next page.', schema: { type: 'integer', minimum: 0, default: 0 } },
        ],
        responses: {
          200: { description: 'One page of your events, newest first.', ...json({
              type: 'object',
              properties: {
                events: { type: 'array', items: ref('EventDetail') },
                total: { type: 'integer', description: 'All of them, before paging.' },
                limit: { type: 'integer' },
                offset: { type: 'integer' },
              },
            }) },
          400: errors.validation,
          401: errors.unauthenticated,
          403: errors.forbidden,
        },
      },
    },
    '/api/events': {
      post: {
        tags: ['Events'],
        summary: 'Create an event',
        description: 'Creates a **draft** event owned by the caller. Drafts are not on the public list. (S02)',
        operationId: 'createEvent',
        security: asUser,
        requestBody: { required: true, ...json(ref('NewEvent')) },
        responses: {
          201: { description: 'The new draft event.', ...json(ref('EventDetail')) },
          400: errors.validation,
          401: errors.unauthenticated,
        },
      },
      get: {
        tags: ['Events'],
        summary: 'Search published events',
        description: 'Search, filter and sort **published** events. Every parameter is optional. (S05)',
        operationId: 'searchEvents',
        security: anyone,
        parameters: [
          { name: 'q', in: 'query', description: 'Text in the title or venue, ignoring case.', schema: { type: 'string' } },
          { name: 'city', in: 'query', description: 'Exact city, ignoring case.', schema: { type: 'string' }, example: 'lagos' },
          { name: 'from', in: 'query', description: 'Earliest start, inclusive.', schema: { type: 'string', format: 'date' } },
          {
            name: 'to',
            in: 'query',
            description: 'Latest start, inclusive. A date-only value includes the whole day.',
            schema: { type: 'string', format: 'date' },
          },
          {
            name: 'maxPriceCents',
            in: 'query',
            description: 'Cheapest tier must cost at most this. Events with no tiers are left out.',
            schema: { type: 'integer', minimum: 0 },
          },
          { name: 'onlyAvailable', in: 'query', description: 'Only events with seats left.', schema: { type: 'boolean' } },
          { name: 'sort', in: 'query', schema: { type: 'string', enum: ['date', 'price', 'availability'], default: 'date' } },
          { name: 'limit', in: 'query', description: 'How many events to return. At most 100.', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
          { name: 'offset', in: 'query', description: 'How many matches to skip, for the next page.', schema: { type: 'integer', minimum: 0, default: 0 } },
        ],
        responses: {
          200: {
            description: 'Matching events. Ties are broken by title, then id.',
            ...json({
              type: 'object',
              properties: {
                events: { type: 'array', items: ref('EventSummary') },
                total: { type: 'integer', description: 'All matches, before paging.' },
                limit: { type: 'integer' },
                offset: { type: 'integer' },
              },
            }),
          },
          400: errors.validation,
        },
      },
    },
    '/api/events/{id}': {
      get: {
        tags: ['Events'],
        summary: 'View an event',
        description: 'A published event, or your own draft. Includes each tier with its seats left.',
        operationId: 'getEvent',
        // Anyone can view a published event; send your token to see your own draft.
        security: [{}, { BearerAuth: [] }],
        parameters: [eventIdParam],
        responses: { 200: { description: 'The event and its tiers.', ...json(ref('EventDetail')) }, 404: errors.notFound },
      },
    },
    '/api/events/{id}/tiers': {
      post: {
        tags: ['Events'],
        summary: 'Add a ticket tier',
        description: 'Only the organizer of the event can add tiers. (S03)',
        operationId: 'addTier',
        security: asUser,
        parameters: [eventIdParam],
        requestBody: { required: true, ...json(ref('NewTier')) },
        responses: {
          201: { description: 'The new tier, with 0 sold.', ...json(ref('Tier')) },
          400: errors.validation,
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
        },
      },
    },
    '/api/events/{id}/publish': {
      post: {
        tags: ['Events'],
        summary: 'Publish an event',
        description: 'Puts the event on the public list. It needs at least one tier. (S04)',
        operationId: 'publishEvent',
        security: asUser,
        parameters: [eventIdParam],
        responses: {
          200: { description: 'The published event.', ...json(ref('EventDetail')) },
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
          409: errorResponse('The event has no tiers.', ['INVALID_STATE']),
        },
      },
    },
    '/api/events/{id}/staff': {
      post: {
        tags: ['Staff'],
        summary: 'Assign a staff member to an event',
        description:
          'Only the organizer of the event can do this. The email must belong to an account with the `staff` role. Assigning someone twice changes nothing. Staff can check people in only at events they are assigned to.',
        operationId: 'assignStaff',
        security: asUser,
        parameters: [eventIdParam],
        requestBody: {
          required: true,
          ...json({ type: 'object', required: ['email'], properties: { email: { type: 'string', format: 'email' } } }),
        },
        responses: {
          201: { description: 'The staff member, now assigned.', ...json(ref('StaffMember')) },
          400: errors.validation,
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
        },
      },
      get: {
        tags: ['Staff'],
        summary: 'Staff assigned to an event',
        operationId: 'listEventStaff',
        security: asUser,
        parameters: [eventIdParam],
        responses: {
          200: { description: 'The assigned staff.', ...json({ type: 'object', properties: { staff: { type: 'array', items: ref('StaffMember') } } }) },
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
        },
      },
    },
    '/api/my/assignments': {
      get: {
        tags: ['Staff'],
        summary: 'Events I can check people in at',
        operationId: 'listMyAssignments',
        security: asUser,
        responses: {
          200: { description: 'The events the staff member is assigned to.', ...json({ type: 'object', properties: { events: { type: 'array', items: ref('AssignedEvent') } } }) },
          401: errors.unauthenticated,
          403: errors.forbidden,
        },
      },
    },
    '/api/events/{id}/unpublish': {
      post: {
        tags: ['Events'],
        summary: 'Unpublish an event',
        description: 'Takes the event off the public list and makes it a draft again. (S04)',
        operationId: 'unpublishEvent',
        security: asUser,
        parameters: [eventIdParam],
        responses: {
          200: { description: 'The event, now a draft.', ...json(ref('EventDetail')) },
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
        },
      },
    },
    '/api/bookings': {
      get: {
        tags: ['Bookings'],
        summary: 'My bookings',
        description: 'Only the caller\'s own bookings, newest first, one page at a time, with the event and tier name. (S13)',
        operationId: 'listMyBookings',
        security: asUser,
        parameters: [
          { name: 'limit', in: 'query', description: 'How many bookings to return. At most 100.', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
          { name: 'offset', in: 'query', description: 'How many to skip, for the next page.', schema: { type: 'integer', minimum: 0, default: 0 } },
        ],
        responses: {
          200: { description: 'One page of your bookings, newest first.', ...json({
              type: 'object',
              properties: {
                bookings: { type: 'array', items: ref('BookingWithEvent') },
                total: { type: 'integer', description: 'All of them, before paging.' },
                limit: { type: 'integer' },
                offset: { type: 'integer' },
              },
            }) },
          400: errors.validation,
          401: errors.unauthenticated,
          403: errors.forbidden,
        },
      },
      post: {
        tags: ['Bookings'],
        summary: 'Book tickets',
        description: 'Holds seats in a tier of a published event. The booking starts as `pending`. (S06)',
        operationId: 'book',
        security: asUser,
        requestBody: { required: true, ...json(ref('NewBooking')) },
        responses: {
          201: { description: 'The pending booking.', ...json(ref('Booking')) },
          400: errors.validation,
          401: errors.unauthenticated,
          404: errors.notFound,
          409: errorResponse('Not enough seats left, or the event is not published.', ['SOLD_OUT', 'INVALID_STATE']),
        },
      },
    },
    '/api/bookings/{reference}': {
      get: {
        tags: ['Bookings'],
        summary: 'View a booking',
        operationId: 'getBooking',
        security: asUser,
        parameters: [referenceParam],
        responses: {
          200: { description: 'The booking.', ...json(ref('Booking')) },
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
        },
      },
    },
    '/api/bookings/{reference}/pay': {
      post: {
        tags: ['Bookings'],
        summary: 'Pay for a booking (mock)',
        description: [
          'Pays a `pending` booking with a mock payment token. No card number is ever sent. (S07)',
          '',
          '- `tok_success` pays.',
          '- `tok_declined` is declined: you get `402 PAYMENT_DECLINED`, the booking stays pending, and you can try again.',
          '',
          'Paying a paid or cancelled booking is refused with `INVALID_TRANSITION`, and the card is never charged twice.',
          '',
          'An unpaid booking must be paid before its `holdExpiresAt`. After that the seats go back on sale and paying is refused with `BOOKING_EXPIRED`.',
        ].join('\n'),
        operationId: 'pay',
        security: asUser,
        parameters: [referenceParam],
        requestBody: {
          required: true,
          ...json({
            type: 'object',
            required: ['paymentToken'],
            properties: { paymentToken: { type: 'string', enum: ['tok_success', 'tok_declined'] } },
          }),
        },
        responses: {
          200: { description: 'The booking, now paid.', ...json(ref('Booking')) },
          400: errors.validation,
          401: errors.unauthenticated,
          402: errorResponse('The mock card was declined.', ['PAYMENT_DECLINED']),
          403: errors.forbidden,
          404: errors.notFound,
          409: errorResponse('The booking is already paid or cancelled, or its time to pay ran out.', [
            'INVALID_TRANSITION',
            'BOOKING_EXPIRED',
          ]),
        },
      },
    },
    '/api/bookings/{reference}/refund': {
      get: {
        tags: ['Bookings'],
        summary: 'Preview the refund for cancelling',
        description: [
          'What cancelling the booking would refund right now, so it can be shown before the attendee confirms. It changes nothing.',
          '',
          'The refund depends on how long is left before the event starts: **7 days or more** refunds 100%, **2 days or more** refunds 50%, and **less than 2 days** refunds nothing. An unpaid booking has nothing to refund.',
        ].join('\n'),
        operationId: 'previewRefund',
        security: asUser,
        parameters: [referenceParam],
        responses: {
          200: { description: 'The refund cancelling would give.', ...json(ref('RefundPreview')) },
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
          409: errorResponse('The booking is already cancelled or refunded, or the event has started.', [
            'INVALID_TRANSITION',
            'EVENT_STARTED',
          ]),
        },
      },
    },
    '/api/bookings/{reference}/ticket': {
      get: {
        tags: ['Check-in'],
        summary: 'Get the ticket for a paid booking',
        description: [
          'Returns the signed token to show as a **QR code**. It contains only the booking reference and the time the booking was paid: no name and no email. It is the same every time for a booking.',
          '',
          'Only the attendee who made the booking can get it, and only while the booking is `paid` (or already checked in).',
        ].join('\n'),
        operationId: 'getTicket',
        security: asUser,
        parameters: [referenceParam],
        responses: {
          200: { description: 'The ticket token.', ...json(ref('Ticket')) },
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
          409: errorResponse('The booking is not paid, or was cancelled.', ['INVALID_STATE']),
        },
      },
    },
    '/api/checkin': {
      post: {
        tags: ['Check-in'],
        summary: 'Check a ticket in at the door',
        description: [
          'Staff send the scanned token and the event they are working at. Only staff **assigned to that event** can do this. (S14, S15)',
          '',
          '- A code that was edited or made up is `INVALID_TICKET`.',
          '- A code for a different event is `WRONG_EVENT`.',
          '- A cancelled or refunded booking is `TICKET_CANCELLED`.',
          '- A code that was already used is `ALREADY_CHECKED_IN`, and the message says when it was first used.',
          '- If two staff scan the same code at the same moment, exactly one is admitted.',
        ].join('\n'),
        operationId: 'checkIn',
        security: asUser,
        requestBody: {
          required: true,
          ...json({
            type: 'object',
            required: ['token', 'eventId'],
            properties: { token: { type: 'string' }, eventId: { type: 'string' } },
          }),
        },
        responses: {
          200: { description: 'The attendee is admitted.', ...json(ref('CheckIn')) },
          400: errorResponse('The input is missing, or the ticket is not genuine.', ['VALIDATION', 'INVALID_TICKET']),
          401: errors.unauthenticated,
          403: errors.forbidden,
          409: errorResponse('The ticket cannot be used here or any more.', [
            'WRONG_EVENT',
            'TICKET_CANCELLED',
            'ALREADY_CHECKED_IN',
            'INVALID_STATE',
          ]),
          429: errors.rateLimited,
        },
      },
    },
    '/api/bookings/{reference}/cancel': {
      post: {
        tags: ['Bookings'],
        summary: 'Cancel a booking',
        description: [
          'Cancels the booking and gives its seats back, exactly once, even if the request is sent twice.',
          '',
          '- An **unpaid** booking is `cancelled` and nothing is refunded.',
          '- A **paid** booking is refunded by the policy (see the refund preview). It becomes `refunded` when money goes back, or `cancelled` when the refund is 0.',
          '',
          'Cancelling a paid booking after the event has started is refused with `EVENT_STARTED`. When seats are freed, the first person on the waitlist is offered them.',
        ].join('\n'),
        operationId: 'cancel',
        security: asUser,
        parameters: [referenceParam],
        responses: {
          200: { description: 'The booking, now `cancelled` or `refunded`.', ...json(ref('Booking')) },
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
          409: errorResponse('The booking is already cancelled or refunded, or the event has started.', [
            'INVALID_TRANSITION',
            'EVENT_STARTED',
          ]),
        },
      },
    },
    '/api/waitlist': {
      post: {
        tags: ['Waitlist'],
        summary: 'Join the waitlist for a sold-out tier',
        description:
          'Adds the caller at the end of the line. Only possible while the tier has fewer seats left than `quantity`. (S11)',
        operationId: 'joinWaitlist',
        security: asUser,
        requestBody: {
          required: true,
          ...json({
            type: 'object',
            required: ['tierId', 'quantity'],
            properties: { tierId: { type: 'string' }, quantity: { type: 'integer', minimum: 1, maximum: 10 } },
          }),
        },
        responses: {
          201: { description: 'Your place in line.', ...json(ref('WaitlistEntry')) },
          400: errors.validation,
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
          409: errorResponse('The tier still has seats, or you are already in line for it.', [
            'NOT_SOLD_OUT',
            'ALREADY_ON_WAITLIST',
            'INVALID_STATE',
          ]),
        },
      },
      get: {
        tags: ['Waitlist'],
        summary: 'My waitlist entries',
        description: 'The caller\'s own entries, newest first, one page at a time. An entry with status `offered` has seats held until `offerExpiresAt`.',
        operationId: 'listMyWaitlist',
        security: asUser,
        parameters: [
          { name: 'limit', in: 'query', description: 'How many entries to return. At most 100.', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
          { name: 'offset', in: 'query', description: 'How many to skip, for the next page.', schema: { type: 'integer', minimum: 0, default: 0 } },
        ],
        responses: {
          200: { description: 'One page of your entries, newest first.', ...json({
              type: 'object',
              properties: {
                entries: { type: 'array', items: ref('WaitlistEntry') },
                total: { type: 'integer', description: 'All of them, before paging.' },
                limit: { type: 'integer' },
                offset: { type: 'integer' },
              },
            }) },
          400: errors.validation,
          401: errors.unauthenticated,
          403: errors.forbidden,
        },
      },
    },
    '/api/waitlist/{id}/accept': {
      post: {
        tags: ['Waitlist'],
        summary: 'Accept an offer of freed seats',
        description: [
          'Turns an open offer into an ordinary **unpaid booking** for the seats being held. Nobody is charged: pay for the booking with `POST /api/bookings/{reference}/pay` before its `holdExpiresAt`. (S12)',
          '',
          'Offers go in order. If an offer is not accepted before `offerExpiresAt`, it passes to the next person in line and accepting is refused with `OFFER_EXPIRED`.',
        ].join('\n'),
        operationId: 'acceptOffer',
        security: asUser,
        parameters: [{ name: 'id', in: 'path', required: true, description: 'Waitlist entry id', schema: { type: 'string' } }],
        responses: {
          201: { description: 'The new unpaid booking.', ...json(ref('Booking')) },
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
          409: errorResponse('The offer ran out, or there is no open offer.', ['OFFER_EXPIRED', 'INVALID_STATE']),
        },
      },
    },
  },
  components: {
    securitySchemes: {
      BearerAuth: {
        type: 'http',
        scheme: 'bearer',
        description: 'The token from signup or login.',
      },
    },
    schemas: {
      Error: {
        type: 'object',
        required: ['error'],
        properties: {
          error: {
            type: 'object',
            required: ['code', 'message'],
            properties: {
              code: { type: 'string', example: 'SOLD_OUT' },
              message: { type: 'string', example: 'Only 1 ticket(s) left in General' },
            },
          },
        },
      },
      NewAccount: {
        type: 'object',
        required: ['name', 'email', 'password'],
        properties: {
          name: { type: 'string', example: 'Ada Obi' },
          email: { type: 'string', example: 'ada@example.com' },
          password: { type: 'string', minLength: 8, example: 'correct horse battery' },
          role: { type: 'string', enum: ['attendee', 'organizer', 'staff'], default: 'attendee' },
        },
      },
      Credentials: {
        type: 'object',
        required: ['email', 'password'],
        properties: { email: { type: 'string' }, password: { type: 'string' } },
      },
      User: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          email: { type: 'string' },
          role: { type: 'string', enum: ['attendee', 'organizer', 'staff'] },
        },
      },
      AuthResult: {
        type: 'object',
        properties: { token: { type: 'string' }, user: ref('User') },
      },
      NewEvent: {
        type: 'object',
        required: ['title', 'city', 'startsAt'],
        properties: {
          title: { type: 'string', example: 'Lagos Tech Meetup' },
          city: { type: 'string', example: 'Lagos' },
          venue: { type: 'string', example: 'Landmark Centre' },
          startsAt: { type: 'string', format: 'date-time', example: '2026-12-05T17:00:00Z' },
        },
      },
      EventSummary: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          city: { type: 'string' },
          venue: { type: 'string' },
          startsAt: { type: 'string', format: 'date-time' },
          status: { type: 'string', enum: ['draft', 'published'] },
          tierCount: { type: 'integer' },
          minPriceCents: { type: ['integer', 'null'], description: 'Price of the cheapest tier, or null with no tiers.' },
          seatsLeft: { type: 'integer', description: 'Seats left across all tiers.' },
        },
      },
      EventDetail: {
        allOf: [
          ref('EventSummary'),
          {
            type: 'object',
            properties: { organizerId: { type: 'string' }, tiers: { type: 'array', items: ref('Tier') } },
          },
        ],
      },
      NewTier: {
        type: 'object',
        required: ['name', 'priceCents', 'capacity'],
        properties: {
          name: { type: 'string', example: 'General' },
          priceCents: { type: 'integer', minimum: 0, example: 500000 },
          capacity: { type: 'integer', minimum: 1, example: 100 },
        },
      },
      Tier: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          eventId: { type: 'string' },
          name: { type: 'string' },
          priceCents: { type: 'integer' },
          capacity: { type: 'integer' },
          sold: { type: 'integer' },
          seatsLeft: { type: 'integer' },
        },
      },
      NewBooking: {
        type: 'object',
        required: ['tierId', 'quantity'],
        properties: { tierId: { type: 'string' }, quantity: { type: 'integer', minimum: 1, maximum: 10, example: 2 } },
      },
      BookingWithEvent: {
        allOf: [
          ref('Booking'),
          {
            type: 'object',
            properties: {
              tierName: { type: 'string' },
              event: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  city: { type: 'string' },
                  venue: { type: 'string' },
                  startsAt: { type: 'string', format: 'date-time' },
                },
              },
            },
          },
        ],
      },
      Booking: {
        type: 'object',
        properties: {
          reference: { type: 'string', example: 'A4WMMBBT' },
          eventId: { type: 'string' },
          tierId: { type: 'string' },
          quantity: { type: 'integer' },
          amountCents: { type: 'integer', description: 'Tier price times quantity.' },
          status: { type: 'string', enum: ['pending', 'paid', 'cancelled', 'refunded', 'checked_in'] },
          createdAt: { type: 'string', format: 'date-time' },
          paidAt: { type: 'string', format: 'date-time' },
          cancelledAt: { type: 'string', format: 'date-time' },
          holdExpiresAt: { type: 'string', format: 'date-time', description: 'Pending bookings only: pay before this time or the booking expires.' },
          expiredAt: { type: 'string', format: 'date-time', description: 'Set when the booking was cancelled because its time to pay ran out.' },
          refundCents: { type: 'integer', description: 'Set when a paid booking was cancelled: the amount returned to the card.' },
          checkedInAt: { type: 'string', format: 'date-time', description: 'Set when staff scanned the ticket at the door.' },
        },
      },
      Ticket: {
        type: 'object',
        properties: {
          reference: { type: 'string', example: 'A4WMMBBT' },
          token: { type: 'string', description: 'Encode this as the QR code.', example: 'v1.A4WMMBBT.1780315200.mT3u...' },
        },
      },
      CheckIn: {
        type: 'object',
        properties: {
          reference: { type: 'string' },
          quantity: { type: 'integer', description: 'How many people this ticket admits.' },
          tierName: { type: 'string' },
          checkedInAt: { type: 'string', format: 'date-time' },
        },
      },
      StaffMember: {
        type: 'object',
        properties: { id: { type: 'string' }, name: { type: 'string' }, email: { type: 'string', format: 'email' } },
      },
      AssignedEvent: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          city: { type: 'string' },
          venue: { type: 'string' },
          startsAt: { type: 'string', format: 'date-time' },
        },
      },
      RefundPreview: {
        type: 'object',
        properties: {
          percent: { type: 'integer', enum: [0, 50, 100] },
          refundCents: { type: 'integer', description: 'Whole cents, rounded down.' },
        },
      },
      WaitlistEntry: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          tierId: { type: 'string' },
          quantity: { type: 'integer' },
          status: { type: 'string', enum: ['waiting', 'offered', 'accepted', 'expired'] },
          createdAt: { type: 'string', format: 'date-time' },
          offeredAt: { type: 'string', format: 'date-time' },
          offerExpiresAt: { type: 'string', format: 'date-time', description: 'Offered entries only: accept before this time.' },
          tierName: { type: 'string', description: 'Only in the list of your entries.' },
          event: { type: 'object', description: 'Only in the list of your entries.', properties: { title: { type: 'string' }, city: { type: 'string' }, venue: { type: 'string' }, startsAt: { type: 'string', format: 'date-time' } } },
        },
      },
    },
  },
};

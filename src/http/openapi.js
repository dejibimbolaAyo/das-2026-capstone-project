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
};

export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'Event Ticketing API',
    version: '1.0.0',
    description: [
      'The Build 4 API (extended in every Build since): create events and ticket tiers, publish them, search, book, pay with a mock card and cancel.',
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
    { name: 'Waitlist', description: 'Join the line for a sold-out tier. A freed seat is offered to the first person, and held for them for a limited time.' },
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
        description: 'The organizer\'s own events, drafts included.',
        operationId: 'listMyEvents',
        security: asUser,
        responses: {
          200: { description: 'Your events.', ...json({ type: 'object', properties: { events: { type: 'array', items: ref('EventDetail') } } }) },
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
      patch: {
        tags: ['Events'],
        summary: 'Edit an event',
        description: 'Only the organizer who owns the event. Send only the fields to change. Status is not editable here: use publish and unpublish.',
        operationId: 'updateEvent',
        security: asUser,
        parameters: [eventIdParam],
        requestBody: { required: true, ...json(ref('EventChanges')) },
        responses: {
          200: { description: 'The updated event.', ...json(ref('EventDetail')) },
          400: errors.validation,
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
        },
      },
    },
    '/api/events/{id}/tiers/{tierId}': {
      patch: {
        tags: ['Events'],
        summary: 'Edit a ticket tier',
        description:
          'Only the organizer who owns the event. A price change applies to NEW bookings only. Capacity cannot go below the tickets already sold or held. Raising it offers the new seats to the waitlist.',
        operationId: 'updateTier',
        security: asUser,
        parameters: [eventIdParam, { name: 'tierId', in: 'path', required: true, description: 'Tier id', schema: { type: 'string' } }],
        requestBody: { required: true, ...json(ref('TierChanges')) },
        responses: {
          200: { description: 'The updated tier.', ...json(ref('Tier')) },
          400: errors.validation,
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
          409: errorResponse('Capacity is lower than the tickets sold or held.', ['TIER_BELOW_SOLD']),
        },
      },
    },
    '/api/events/{id}/bookings': {
      get: {
        tags: ['Events'],
        summary: 'Bookings for my event',
        description: 'Only the organizer who owns the event sees its bookings. Newest first, one page at a time, with attendee names and a money summary in whole cents.',
        operationId: 'listEventBookings',
        security: asUser,
        parameters: [
          eventIdParam,
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', minimum: 0 } },
        ],
        responses: {
          200: { description: 'One page of bookings.', ...json(ref('EventBookings')) },
          400: errors.validation,
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
        },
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
        description: 'Only the caller\'s own bookings, newest first, with the event and tier name. (S13)',
        operationId: 'listMyBookings',
        security: asUser,
        responses: {
          200: { description: 'Your bookings.', ...json({ type: 'object', properties: { bookings: { type: 'array', items: ref('BookingWithEvent') } } }) },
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
          409: errorResponse('Not enough seats left, the event is not published, or it has already started.', ['SOLD_OUT', 'INVALID_STATE', 'EVENT_STARTED']),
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
          409: errorResponse('The booking is already paid or cancelled.', ['INVALID_TRANSITION']),
        },
      },
    },
    '/api/bookings/{reference}/cancel': {
      post: {
        tags: ['Bookings'],
        summary: 'Cancel a booking',
        description: [
          'Cancels a `pending` booking and gives its seats back.',
          'A `paid` booking is refunded by how far away the event is: **7 days or more: 100%, 2 days or more: 50%, less: 0%**. The seats come back either way, and exactly once. Cancelling twice is refused.',
          'Once the event has started, a paid booking cannot be cancelled. Call `GET /api/bookings/{reference}/refund-preview` first to show the amount.',
        ].join('\n\n'),
        operationId: 'cancel',
        security: asUser,
        parameters: [referenceParam],
        responses: {
          200: { description: 'The booking, now `cancelled` or `refunded` (with `refundCents`).', ...json(ref('Booking')) },
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
          409: errorResponse('Already cancelled, refunded or checked in, or the event has started.', ['INVALID_TRANSITION', 'EVENT_STARTED']),
          502: errorResponse('The payment provider could not make the refund. The booking is still paid. Try again.', ['REFUND_FAILED']),
        },
      },
    },
    '/api/bookings/{reference}/refund-preview': {
      get: {
        tags: ['Bookings'],
        summary: 'What would cancelling pay back?',
        description: 'Shows the refund for a booking without changing anything, so a screen can show the amount before the person confirms.',
        operationId: 'refundPreview',
        security: asUser,
        parameters: [referenceParam],
        responses: {
          200: { description: 'The refund the policy gives right now.', ...json(ref('RefundPreview')) },
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
          409: errorResponse('The booking cannot be cancelled, or the event has started.', ['INVALID_TRANSITION', 'EVENT_STARTED']),
        },
      },
    },
    '/api/bookings/{reference}/ticket': {
      get: {
        tags: ['Check-in'],
        summary: 'The signed code for my ticket QR',
        description: 'Returns the text to draw as a QR code. Only the person who made a `paid` (or already checked-in) booking can ask for it. (S14)',
        operationId: 'getTicket',
        security: asUser,
        parameters: [referenceParam],
        responses: {
          200: { description: 'The signed ticket code.', ...json(ref('Ticket')) },
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
          409: errorResponse('The booking is not paid, so it has no ticket.', ['INVALID_STATE']),
        },
      },
    },
    '/api/events/{id}/staff': {
      post: {
        tags: ['Check-in'],
        summary: 'Let a staff account scan tickets for my event',
        description: 'Organizer only, and only for their own event. Staff can scan only the events they are assigned to.',
        operationId: 'assignStaff',
        security: asUser,
        parameters: [eventIdParam],
        requestBody: { required: true, ...json({ type: 'object', required: ['email'], properties: { email: { type: 'string', format: 'email' } } }) },
        responses: {
          201: { description: 'The staff account is assigned.', ...json({ type: 'object', properties: { eventId: { type: 'string' }, staffId: { type: 'string' } } }) },
          400: errors.validation,
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
        },
      },
    },
    '/api/my/staff-events': {
      get: {
        tags: ['Check-in'],
        summary: 'The events I may scan',
        description: 'Staff only. The events an organizer assigned to this account, soonest first.',
        operationId: 'myStaffEvents',
        security: asUser,
        responses: {
          200: { description: 'The assigned events.', ...json({ type: 'object', properties: { events: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, title: { type: 'string' }, city: { type: 'string' }, venue: { type: 'string' }, startsAt: { type: 'string', format: 'date-time' } } } } } }) },
          401: errors.unauthenticated,
          403: errors.forbidden,
        },
      },
    },
    '/api/checkin': {
      post: {
        tags: ['Check-in'],
        summary: 'Scan a ticket at the door',
        description: 'Staff only, for an event they are assigned to. Admits a paid booking once. Limited per IP address. (S14, S15)',
        operationId: 'checkin',
        security: asUser,
        requestBody: {
          required: true,
          ...json({
            type: 'object',
            required: ['eventId', 'code'],
            properties: { eventId: { type: 'string' }, code: { type: 'string', description: 'The text of the QR code.' } },
          }),
        },
        responses: {
          200: { description: 'Admitted. The time is recorded.', ...json(ref('CheckinResult')) },
          400: errors.validation,
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
          409: errorResponse('For another event, already scanned (the message says when), or the booking was cancelled or refunded.', ['WRONG_EVENT', 'ALREADY_USED', 'TICKET_VOID']),
          422: errorResponse('The code was edited or made up.', ['INVALID_TICKET']),
          429: errorResponse('Too many attempts from this IP address. The Retry-After header says how many seconds to wait.', ['RATE_LIMITED']),
        },
      },
    },
    '/api/tiers/{tierId}/waitlist': {
      post: {
        tags: ['Waitlist'],
        summary: 'Join the waitlist of a sold-out tier',
        description: 'Adds you at the end of the line. (S11)',
        operationId: 'joinWaitlist',
        security: asUser,
        parameters: [{ name: 'tierId', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: { required: false, ...json({ type: 'object', properties: { quantity: { type: 'integer', minimum: 1, maximum: 10, default: 1 } } }) },
        responses: {
          201: { description: 'Your place in line.', ...json(ref('WaitlistEntry')) },
          400: errors.validation,
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
          409: errorResponse('There are seats left, you are already waiting, or the event has already started.', ['NOT_SOLD_OUT', 'ALREADY_ON_WAITLIST', 'INVALID_STATE', 'EVENT_STARTED']),
        },
      },
    },
    '/api/my/waitlist': {
      get: {
        tags: ['Waitlist'],
        summary: 'My waitlist entries and offers',
        description: 'Entries that are `waiting` (with `position`) or `offered` (with `offerExpiresAt`, the deadline to accept).',
        operationId: 'myWaitlist',
        security: asUser,
        responses: {
          200: { description: 'Your entries.', ...json({ type: 'object', properties: { entries: { type: 'array', items: ref('WaitlistEntry') } } }) },
          401: errors.unauthenticated,
          403: errors.forbidden,
        },
      },
    },
    '/api/waitlist/{id}/accept': {
      post: {
        tags: ['Waitlist'],
        summary: 'Accept an offered seat',
        description: 'Turns your offer into a `pending` booking. The seats were held for you, so pay it like any booking. (S12)',
        operationId: 'acceptOffer',
        security: asUser,
        parameters: [{ name: 'id', in: 'path', required: true, description: 'Waitlist entry id', schema: { type: 'string' } }],
        responses: {
          200: { description: 'The pending booking.', ...json(ref('Booking')) },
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
          title: { type: 'string', maxLength: 120, example: 'Lagos Tech Meetup' },
          city: { type: 'string', maxLength: 80, example: 'Lagos' },
          venue: { type: 'string', maxLength: 120, example: 'Landmark Centre' },
          startsAt: { type: 'string', format: 'date-time', description: 'Must be in the future.', example: '2030-12-05T17:00:00Z' },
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
      EventChanges: {
        type: 'object',
        description: 'Any of these. Fields you leave out stay as they are.',
        properties: {
          title: { type: 'string', maxLength: 120 },
          city: { type: 'string', maxLength: 80 },
          venue: { type: 'string', maxLength: 120 },
          startsAt: { type: 'string', format: 'date-time', description: 'A changed date must be in the future.' },
        },
      },
      TierChanges: {
        type: 'object',
        description: 'Any of these. Fields you leave out stay as they are.',
        properties: {
          name: { type: 'string' },
          priceCents: { type: 'integer', minimum: 0 },
          capacity: { type: 'integer', minimum: 1 },
        },
      },
      EventBookings: {
        type: 'object',
        properties: {
          bookings: {
            type: 'array',
            items: { allOf: [ref('Booking'), { type: 'object', properties: { attendeeName: { type: 'string' }, tierName: { type: 'string' } } }] },
          },
          total: { type: 'integer' },
          limit: { type: 'integer' },
          offset: { type: 'integer' },
          summary: {
            type: 'object',
            properties: {
              ticketsSold: { type: 'integer', description: 'Tickets in paid or checked-in bookings.' },
              revenueCents: { type: 'integer', description: 'Whole cents from paid or checked-in bookings.' },
              checkedIn: { type: 'integer' },
            },
          },
        },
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
          refundCents: { type: 'integer', description: 'Money given back when a paid booking was cancelled.' },
          checkedInAt: { type: 'string', format: 'date-time', description: 'When staff admitted this booking at the door.' },
        },
      },
      Ticket: {
        type: 'object',
        properties: {
          reference: { type: 'string', example: 'A4WMMBBT' },
          code: { type: 'string', description: 'Signed text to show as a QR code. It holds only the booking reference and the time it was made.' },
        },
      },
      CheckinResult: {
        type: 'object',
        properties: {
          reference: { type: 'string' },
          quantity: { type: 'integer', description: 'How many people this ticket admits.' },
          tierName: { type: 'string' },
          checkedInAt: { type: 'string', format: 'date-time' },
        },
      },
      RefundPreview: {
        type: 'object',
        properties: {
          reference: { type: 'string' },
          status: { type: 'string' },
          amountCents: { type: 'integer', description: 'What was paid. 0 for an unpaid booking.' },
          percent: { type: 'integer', enum: [0, 50, 100] },
          refundCents: { type: 'integer' },
        },
      },
      WaitlistEntry: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          tierId: { type: 'string' },
          tierName: { type: 'string' },
          quantity: { type: 'integer' },
          status: { type: 'string', enum: ['waiting', 'offered', 'accepted', 'expired'] },
          position: { type: ['integer', 'null'], description: 'Your place in line while `waiting`.' },
          offerExpiresAt: { type: 'string', format: 'date-time', description: 'While `offered`: accept before this time.' },
          event: { type: 'object', properties: { id: { type: 'string' }, title: { type: 'string' }, city: { type: 'string' }, startsAt: { type: 'string', format: 'date-time' } } },
        },
      },
    },
  },
};

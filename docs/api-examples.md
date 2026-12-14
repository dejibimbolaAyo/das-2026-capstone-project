# API examples (Build 4–9)

Every API call below uses the current authentication system. The examples follow the normal workflow: create an account, create an event, add a ticket tier, publish, search, book, pay, and cancel.

Start the server first:

```bash
npm start
```

The server listens on `http://localhost:3000`.

The full API reference is available at:

`http://localhost:3000/docs`

Since Build 5, data is stored in SQLite (`data/ticketing.db`) and survives a server restart. Run `npm run seed` for sample events, or delete the `data/` folder to start with an empty database.

## Authentication

The API uses signed Bearer tokens.

Create separate accounts for the organizer and attendee. Signup returns a token and the public user details.

### 1. Create an organizer account

```bash
curl -s -X POST http://localhost:3000/api/auth/signup \
  -H 'content-type: application/json' \
  -d '{"name":"Event Organizer","email":"organizer@example.com","password":"organizer-pass-123","role":"organizer"}'
```

The response contains a `token` and `user`. Copy the token:

```bash
ORGANIZER_TOKEN=paste-organizer-token-here
```

### 2. Create an attendee account

```bash
curl -s -X POST http://localhost:3000/api/auth/signup \
  -H 'content-type: application/json' \
  -d '{"name":"Ada Attendee","email":"ada@example.com","password":"attendee-pass-123","role":"attendee"}'
```

Copy the returned token:

```bash
ATTENDEE_TOKEN=paste-attendee-token-here
```

For protected requests, include:

```bash
-H "Authorization: Bearer $ORGANIZER_TOKEN"
```

Use the attendee token for attendee actions.

## Errors

Every error uses the same JSON structure:

```json
{
  "error": {
    "code": "SOLD_OUT",
    "message": "Only 1 ticket(s) left in General"
  }
}
```

| Code | Status | Meaning |
|---|---:|---|
| `VALIDATION`, `INVALID_JSON` | 400 | Input is missing or invalid |
| `UNAUTHENTICATED` | 401 | Bearer token is missing, invalid or expired |
| `PAYMENT_DECLINED` | 402 | Mock payment was declined; booking stays pending |
| `FORBIDDEN` | 403 | Wrong role or resource does not belong to the caller |
| `NOT_FOUND` | 404 | Event, tier, booking or route does not exist |
| `SOLD_OUT`, `INVALID_STATE`, `INVALID_TRANSITION` | 409 | Request conflicts with the current state |

## 3. Create an event (organizer)

```bash
curl -s -X POST http://localhost:3000/api/events \
  -H 'content-type: application/json' \
  -H "Authorization: Bearer $ORGANIZER_TOKEN" \
  -d '{"title":"Lagos Tech Meetup","city":"Lagos","venue":"Landmark Centre","startsAt":"2026-12-05T17:00:00Z"}'
```

Expected status: `201 Created`.

The response contains the new draft event. Copy its `id`:

```bash
EVENT_ID=paste-event-id-here
```

## 4. Add a ticket tier (organizer)

`priceCents` is a whole number of cents or kobo. For example, `500000` represents 5,000.00.

```bash
curl -s -X POST "http://localhost:3000/api/events/$EVENT_ID/tiers" \
  -H 'content-type: application/json' \
  -H "Authorization: Bearer $ORGANIZER_TOKEN" \
  -d '{"name":"General","priceCents":500000,"capacity":100}'
```

Expected status: `201 Created`.

The response contains the tier, including `sold: 0` and `seatsLeft: 100`. Copy its `id`:

```bash
TIER_ID=paste-tier-id-here
```

## 5. Publish the event (organizer)

```bash
curl -s -X POST "http://localhost:3000/api/events/$EVENT_ID/publish" \
  -H "Authorization: Bearer $ORGANIZER_TOKEN"
```

Expected status: `200 OK`, with `"status":"published"`.

An event without ticket tiers cannot be published and returns `409 INVALID_STATE`.

To remove the event from public listings:

```bash
curl -s -X POST "http://localhost:3000/api/events/$EVENT_ID/unpublish" \
  -H "Authorization: Bearer $ORGANIZER_TOKEN"
```

The event returns to draft; it is not deleted.

Publish it again before continuing with the booking examples.

## 6. Search published events (anyone)

All query parameters are optional:

- `q`: title or venue search.
- `city`: city filter.
- `from`: start date.
- `to`: end date. A date-only value includes the whole day.
- `maxPriceCents`: maximum ticket price.
- `onlyAvailable=true`: show events with available tickets.
- `sort`: `date` (default), `price` or `availability`.

```bash
curl -s 'http://localhost:3000/api/events?city=lagos&maxPriceCents=600000&sort=price'
```

Expected status: `200 OK`, with an `events` array. Draft events are not included.

## 7. View one event (anyone)

```bash
curl -s "http://localhost:3000/api/events/$EVENT_ID"
```

Expected status: `200 OK`, with the event and its ticket tiers, including `seatsLeft`.

## 8. Book tickets (attendee)

```bash
curl -s -X POST http://localhost:3000/api/bookings \
  -H 'content-type: application/json' \
  -H "Authorization: Bearer $ATTENDEE_TOKEN" \
  -d "{\"tierId\":\"$TIER_ID\",\"quantity\":2}"
```

Expected status: `201 Created`.

The response contains a pending booking, its `amountCents` and its `reference`. Copy the reference:

```bash
REF=paste-booking-reference-here
```

## 9. View a booking (the attendee who made it)

```bash
curl -s "http://localhost:3000/api/bookings/$REF" \
  -H "Authorization: Bearer $ATTENDEE_TOKEN"
```

Only the attendee who owns the booking can view it.

## 10. Pay for a booking (attendee)

The mock gateway accepts a payment token, not a card number:

- `tok_success`: payment succeeds.
- `tok_declined`: payment is declined.

A declined payment returns `402 PAYMENT_DECLINED`. The booking stays pending, so payment can be retried.

```bash
curl -s -X POST "http://localhost:3000/api/bookings/$REF/pay" \
  -H 'content-type: application/json' \
  -H "Authorization: Bearer $ATTENDEE_TOKEN" \
  -d '{"paymentToken":"tok_declined"}'
```

Retry with the successful token:

```bash
curl -s -X POST "http://localhost:3000/api/bookings/$REF/pay" \
  -H 'content-type: application/json' \
  -H "Authorization: Bearer $ATTENDEE_TOKEN" \
  -d '{"paymentToken":"tok_success"}'
```

Expected status: `200 OK`, with `"status":"paid"`.

Paying again returns `409 INVALID_TRANSITION`. The payment gateway must not charge the booking a second time.

A cancelled booking cannot be paid.

## 11. Cancel an unpaid booking (attendee)

Create another booking using step 8, copy its new reference, and cancel that booking:

```bash
curl -s -X POST "http://localhost:3000/api/bookings/$REF/cancel" \
  -H "Authorization: Bearer $ATTENDEE_TOKEN"
```

Expected status: `200 OK`, with `"status":"cancelled"`.

The reserved seats are returned to the ticket tier. A paid booking cannot be cancelled through this endpoint; paid-booking refunds are handled in Build 8.

## 12. Check the logged-in account

```bash
curl -s http://localhost:3000/api/auth/me \
  -H "Authorization: Bearer $ATTENDEE_TOKEN"
```

Expected status: `200 OK`, with the authenticated user's public details.

## Health check

The health endpoint does not require authentication:

```bash
curl -s http://localhost:3000/health
```

Expected response:

```json
{"status":"ok"}
```

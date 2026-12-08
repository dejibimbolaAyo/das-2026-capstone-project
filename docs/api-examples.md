# API examples (Build 4)

Every call the API supports, with `curl`, in the order you would use them:
create, publish, book, pay. Start the server first:

```bash
npm start          # listens on http://localhost:3000
```

The full reference, where you can also try each call, is at http://localhost:3000/docs.

Since Build 5 the data is stored in SQLite (`data/ticketing.db`), so it survives
a restart. Run `npm run seed` once for a few sample events, or delete the
`data/` folder to start empty. Ids and booking references are new for every
event and booking: copy them from each response into the variables below.

Until Build 7 adds login, the caller says who they are with the `x-user-id`
header. Calls that change data need it.

## Paging

Lists that can grow come back one page at a time: `GET /api/events`, `GET /api/my/events`,
`GET /api/bookings` and `GET /api/waitlist`. Add `?limit=` (1 to 100, default 20) and
`?offset=` (how many to skip, default 0). The answer carries `total` (everything the caller
has, before paging), `limit` and `offset`, so a screen can say "Showing 20 of 134" and know
when to stop asking:

```bash
curl -s 'http://localhost:3000/api/bookings?limit=10&offset=10' -H "authorization: Bearer $ATTENDEE_TOKEN"
# {"bookings":[...],"total":34,"limit":10,"offset":10}
```

A `limit` or `offset` that is not a whole number, or is below its minimum, is a `400 VALIDATION`;
a `limit` above 100 is lowered to 100. Lists that stay small (an event's staff, a staff
member's assigned events) are not paged.

## Errors

Every error has the same shape:

```json
{ "error": { "code": "SOLD_OUT", "message": "Only 1 ticket(s) left in General" } }
```

| Code | Status | When |
|---|---|---|
| `VALIDATION`, `INVALID_JSON` | 400 | The input is missing or wrong |
| `UNAUTHENTICATED` | 401 | No `x-user-id` header |
| `PAYMENT_DECLINED` | 402 | The mock card was declined. The booking stays pending |
| `FORBIDDEN` | 403 | Not your event or not your booking |
| `NOT_FOUND` | 404 | No such event, tier, booking or route |
| `SOLD_OUT`, `INVALID_STATE`, `INVALID_TRANSITION` | 409 | The request clashes with the current state |
| `BOOKING_EXPIRED` | 409 | The time to pay for the booking ran out (Build 8) |
| `EVENT_STARTED` | 409 | A paid booking cannot be cancelled once the event has started (Build 8) |
| `NOT_SOLD_OUT`, `ALREADY_ON_WAITLIST`, `OFFER_EXPIRED` | 409 | A waitlist rule was broken (Build 8) |
| `INVALID_TICKET` | 400 | The scanned code was edited or made up (Build 9) |
| `WRONG_EVENT`, `TICKET_CANCELLED`, `ALREADY_CHECKED_IN` | 409 | The ticket is for another event, was cancelled or refunded, or was already used (Build 9) |
| `RATE_LIMITED` | 429 | Too many login or check-in attempts. The `Retry-After` header says how many seconds to wait (Build 9) |

## 1. Create an event (organizer)

```bash
curl -s -X POST http://localhost:3000/api/events \
  -H 'content-type: application/json' -H 'x-user-id: org-1' \
  -d '{"title":"Lagos Tech Meetup","city":"Lagos","venue":"Landmark Centre","startsAt":"2026-12-05T17:00:00Z"}'
```

`201` with the new draft event. Copy its id:

```bash
EVENT_ID=paste-the-id-here
```

## 2. Add a ticket tier (organizer)

`priceCents` is whole cents (or kobo): 500000 is 5,000.00.

```bash
curl -s -X POST http://localhost:3000/api/events/$EVENT_ID/tiers \
  -H 'content-type: application/json' -H 'x-user-id: org-1' \
  -d '{"name":"General","priceCents":500000,"capacity":100}'
```

`201` with the tier, `sold: 0` and `seatsLeft: 100`. Copy its id:

```bash
TIER_ID=paste-the-id-here
```

## 3. Publish the event (organizer)

```bash
curl -s -X POST http://localhost:3000/api/events/$EVENT_ID/publish -H 'x-user-id: org-1'
```

`200` with `"status":"published"`. An event with no tiers gets `409 INVALID_STATE`.

To take it off the public list again:

```bash
curl -s -X POST http://localhost:3000/api/events/$EVENT_ID/unpublish -H 'x-user-id: org-1'
```

(Publish it again before you carry on.)

## 4. Search published events (anyone)

All query parameters are optional: `q` (title or venue), `city`, `from`, `to`
(a date-only `to` includes the whole day), `maxPriceCents`, `onlyAvailable=true`,
and `sort` = `date` (default), `price` or `availability`.

```bash
curl -s 'http://localhost:3000/api/events?city=lagos&maxPriceCents=600000&sort=price'
```

`200` with `{"events":[...]}`. Drafts are never listed.

## 5. View one event (anyone)

```bash
curl -s http://localhost:3000/api/events/$EVENT_ID
```

`200` with the event and its tiers, including `seatsLeft` for each.

## 6. Book tickets (attendee)

```bash
curl -s -X POST http://localhost:3000/api/bookings \
  -H 'content-type: application/json' -H 'x-user-id: ada' \
  -d "{\"tierId\":\"$TIER_ID\",\"quantity\":2}"
```

`201` with a `pending` booking, its `amountCents` and its `reference`. Copy the reference:

```bash
REF=paste-the-reference-here
```

## 7. View a booking (the attendee who made it)

```bash
curl -s http://localhost:3000/api/bookings/$REF -H 'x-user-id: ada'
```

## 8. Pay for a booking (the attendee who made it)

The mock gateway never sees a card number. It takes a payment token instead:
`tok_success` pays, `tok_declined` is declined.

A declined card (`402 PAYMENT_DECLINED`, the booking stays pending):

```bash
curl -s -X POST http://localhost:3000/api/bookings/$REF/pay \
  -H 'content-type: application/json' -H 'x-user-id: ada' \
  -d '{"paymentToken":"tok_declined"}'
```

A valid card (`200`, `"status":"paid"`):

```bash
curl -s -X POST http://localhost:3000/api/bookings/$REF/pay \
  -H 'content-type: application/json' -H 'x-user-id: ada' \
  -d '{"paymentToken":"tok_success"}'
```

Paying again gets `409 INVALID_TRANSITION`, and the card is not charged a second time.

## 9. Cancel a booking, and the refund (the attendee who made it)

Calls from here on use a login token, as in Build 7 (`ATTENDEE_TOKEN` comes from
`POST /api/auth/login`). The `x-user-id` header in the steps above is from Build 4.

An unpaid booking is cancelled and its seats go back to the tier:

```bash
curl -s -X POST http://localhost:3000/api/bookings/$REF/cancel \
  -H "authorization: Bearer $ATTENDEE_TOKEN"
```

`200` with `"status":"cancelled"`.

A **paid** booking is refunded by how long is left before the event starts:

| Time left | Refund |
|---|---|
| 7 days or more | 100% |
| 2 days or more | 50% |
| Less than 2 days | nothing, but the seats are still released |

Ask first, to show the amount before the attendee confirms (nothing changes):

```bash
curl -s http://localhost:3000/api/bookings/$REF/refund \
  -H "authorization: Bearer $ATTENDEE_TOKEN"
# {"percent":50,"refundCents":250000}
```

Then cancel. The response has `"status":"refunded"` and `refundCents` (or
`"status":"cancelled"` with `0` when nothing goes back). Cancelling again gets
`409 INVALID_TRANSITION` and the seats are not released a second time. Once the
event has started, cancelling a paid booking gets `409 EVENT_STARTED`.

## 10. Unpaid bookings expire

A pending booking has a `holdExpiresAt` time. If it is not paid by then, the
server cancels it and puts its seats back on sale. Paying after that gets
`409 BOOKING_EXPIRED`.

## 11. The waitlist (the attendee)

When a tier is sold out, join the line:

```bash
curl -s -X POST http://localhost:3000/api/waitlist \
  -H 'content-type: application/json' -H "authorization: Bearer $ATTENDEE_TOKEN" \
  -d '{"tierId":"'$TIER_ID'","quantity":1}'
```

`201` with `"status":"waiting"`. A tier that still has seats gets `409 NOT_SOLD_OUT`,
and joining twice gets `409 ALREADY_ON_WAITLIST`.

When seats are freed (a cancellation, or an unpaid booking expiring), the person
who has waited longest is **offered** them. The seats are held for that person
until `offerExpiresAt`; if they do not accept in time, the offer passes to the
next person. See your entries:

```bash
curl -s http://localhost:3000/api/waitlist -H "authorization: Bearer $ATTENDEE_TOKEN"
```

Accept an offer. This creates an ordinary unpaid booking (nobody is charged),
which you then pay for as in step 8:

```bash
curl -s -X POST http://localhost:3000/api/waitlist/$ENTRY_ID/accept \
  -H "authorization: Bearer $ATTENDEE_TOKEN"
```

`201` with the new booking. After the offer's time is up you get `409 OFFER_EXPIRED`.

## 12. Assign staff to an event (the event's organizer)

Staff can check people in only at events they are assigned to. The person must
already have signed up with `"role":"staff"`.

```bash
curl -s -X POST http://localhost:3000/api/events/$EVENT_ID/staff \
  -H 'content-type: application/json' -H "authorization: Bearer $ORGANIZER_TOKEN" \
  -d '{"email":"sam@example.com"}'
```

`201` with the staff member. Assigning twice changes nothing. A non-staff or
unknown email gets `404 NOT_FOUND`, and another organizer's event gets `403 FORBIDDEN`.

```bash
curl -s http://localhost:3000/api/events/$EVENT_ID/staff -H "authorization: Bearer $ORGANIZER_TOKEN"
curl -s http://localhost:3000/api/my/assignments -H "authorization: Bearer $STAFF_TOKEN"   # as staff
```

## 13. Get a ticket (the attendee, for a paid booking)

```bash
curl -s http://localhost:3000/api/bookings/$REF/ticket -H "authorization: Bearer $ATTENDEE_TOKEN"
# {"reference":"A4WMMBBT","token":"v1.A4WMMBBT.1780315200.mT3u..."}
```

The `token` is what the website turns into a QR code. It holds only the booking
reference and when it was paid. An unpaid or cancelled booking gets `409 INVALID_STATE`.

## 14. Check a ticket in (assigned staff)

```bash
curl -s -X POST http://localhost:3000/api/checkin \
  -H 'content-type: application/json' -H "authorization: Bearer $STAFF_TOKEN" \
  -d '{"token":"'$TICKET_TOKEN'","eventId":"'$EVENT_ID'"}'
```

`200` with `reference`, `quantity` (how many people it admits), `tierName` and `checkedInAt`.

| Result | Meaning |
|---|---|
| `400 INVALID_TICKET` | The code was edited or made up |
| `409 WRONG_EVENT` | The code is for a different event |
| `409 TICKET_CANCELLED` | The booking was cancelled or refunded |
| `409 ALREADY_CHECKED_IN` | Already used. The message says when it was first used |
| `403 FORBIDDEN` | Not a staff account, or not assigned to this event |
| `429 RATE_LIMITED` | Too many attempts |

## Health check

```bash
curl -s http://localhost:3000/health
```

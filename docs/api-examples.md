# API examples (Build 4)

This walkthrough uses Windows PowerShell and `curl.exe`. Start the server from this project directory:

```powershell
npm.cmd start
```

Leave that terminal open. Run the following commands in a second PowerShell terminal. The interactive reference is at http://localhost:3000/docs.

The app stores data in SQLite (`data/ticketing.db`). Run `npm.cmd run seed` once for sample events, or delete `data/` to start empty.

For a stable walkthrough, set an authentication secret before starting the server:

```powershell
$env:AUTH_SECRET="your-long-random-demo-secret-at-least-16-chars"
npm.cmd start
```

## First command after starting the server

```powershell
curl.exe -sS http://localhost:3000/health
```

It returns `{"status":"ok"}`.

## Errors

Every error has the same shape:

```json
{ "error": { "code": "SOLD_OUT", "message": "Only 1 ticket(s) left in General" } }
```

| Code | Status | When |
|---|---|---|
| `VALIDATION`, `INVALID_JSON` | 400 | The input is missing or wrong |
| `UNAUTHENTICATED` | 401 | No valid Bearer tokentoken |
| `PAYMENT_DECLINED` | 402 | The mock card was declined. The booking stays pending |
| `FORBIDDEN` | 403 | Not your event or not your booking |
| `NOT_FOUND` | 404 | No such event, tier, booking or route |
| `SOLD_OUT`, `INVALID_STATE`, `INVALID_TRANSITION` | 409 | The request clashes with the current state |

## 1. Sign up demo accounts

Create an organizer account:

```powershell
'{"name":"Demo Organizer","email":"organizer@example.com","password":"DemoPass123!","role":"organizer"}' |
  curl.exe -sS -X POST http://localhost:3000/api/auth/signup `
    -H "Content-Type: application/json" `
    --data-binary '@-'
```

Create an attendee account:

```powershell
'{"name":"Ada Attendee","email":"ada@example.com","password":"DemoPass123!","role":"attendee"}' |
  curl.exe -sS -X POST http://localhost:3000/api/auth/signup `
    -H "Content-Type: application/json" `
    --data-binary '@-'
```

If an account already exists, log in instead.

## 2. Log in and save the tokens

```powershell
$ORGANIZER_TOKEN = ('{"email":"organizer@example.com","password":"DemoPass123!"}' |
  curl.exe -sS -X POST http://localhost:3000/api/auth/login `
    -H "Content-Type: application/json" `
    --data-binary '@-' |
  ConvertFrom-Json).token

$ATTENDEE_TOKEN = ('{"email":"ada@example.com","password":"DemoPass123!"}' |
  curl.exe -sS -X POST http://localhost:3000/api/auth/login `
    -H "Content-Type: application/json" `
    --data-binary '@-' |
  ConvertFrom-Json).token

$ORGANIZER_TOKEN
$ATTENDEE_TOKEN
```

Use `Authorization: Bearer $ORGANIZER_TOKEN` for organizer calls and
`Authorization: Bearer $ATTENDEE_TOKEN` for attendee calls.

## 3. Create an event (organizer)

```powershell
$EVENT_ID = ('{"title":"Lagos Tech Meetup","city":"Lagos","venue":"Landmark Centre","startsAt":"2026-12-05T17:00:00Z"}' |
  curl.exe -sS -X POST http://localhost:3000/api/events `
    -H "Content-Type: application/json" `
    -H "Authorization: Bearer $ORGANIZER_TOKEN" `
    --data-binary '@-' |
  ConvertFrom-Json).id

$EVENT_ID
```

This returns `201` with a new draft event.

## 4. Add a ticket tier (organizer)

`priceCents` is whole cents (or kobo): 500000 is 5,000.00.

```powershell
$TIER_ID = ('{"name":"General","priceCents":500000,"capacity":100}' |
  curl.exe -sS -X POST "http://localhost:3000/api/events/$EVENT_ID/tiers" `
    -H "Content-Type: application/json" `
    -H "Authorization: Bearer $ORGANIZER_TOKEN" `
    --data-binary '@-' |
  ConvertFrom-Json).id

$TIER_ID
```

This returns `201` with `sold: 0` and `seatsLeft: 100`.

## 5. Publish the event (organizer)

```powershell
curl.exe -sS -X POST "http://localhost:3000/api/events/$EVENT_ID/publish" `
  -H "Authorization: Bearer $ORGANIZER_TOKEN"
```

This returns `200` with `"status":"published"`. Publishing an event with no tiers returns `409 INVALID_STATE`.

To take it off the public list, then publish it again:

```powershell
curl.exe -sS -X POST "http://localhost:3000/api/events/$EVENT_ID/unpublish" `
  -H "Authorization: Bearer $ORGANIZER_TOKEN"

curl.exe -sS -X POST "http://localhost:3000/api/events/$EVENT_ID/publish" `
  -H "Authorization: Bearer $ORGANIZER_TOKEN"
```

## 6. Search published events (anyone)

All query parameters are optional: `q`, `city`, `from`, `to`, `maxPriceCents`,
`onlyAvailable=true`, and `sort=date`, `sort=price`, or `sort=availability`.
A date-only `to` includes the whole day.

```powershell
curl.exe -sS "http://localhost:3000/api/events?city=lagos&maxPriceCents=600000&sort=price"
```

This returns `200` with `{"events":[...]}`. Draft events are not listed.

## 7. View one event (anyone)

```powershell
curl.exe -sS "http://localhost:3000/api/events/$EVENT_ID"
```

The response includes the event and its tiers, including `seatsLeft`.

## 8. Book tickets (attendee)

```powershell
$PAID_REF = ("{\"tierId\":\"$TIER_ID\",\"quantity\":2}" |
  curl.exe -sS -X POST http://localhost:3000/api/bookings `
    -H "Content-Type: application/json" `
    -H "Authorization: Bearer $ATTENDEE_TOKEN" `
    --data-binary '@-' |
  ConvertFrom-Json).reference

$PAID_REF
```

This returns `201` with a `pending` booking and whole-cents `amountCents`.

## 9. View the booking (attendee)

```powershell
curl.exe -sS "http://localhost:3000/api/bookings/$PAID_REF" `
  -H "Authorization: Bearer $ATTENDEE_TOKEN"
```

## 10. Pay with a mock card (attendee)

The mock gateway never sees a card number. `tok_success` succeeds and `tok_declined` is declined.

A declined card returns `402 PAYMENT_DECLINED`; the booking stays pending:

```powershell
'{"paymentToken":"tok_declined"}' |
  curl.exe -sS -X POST "http://localhost:3000/api/bookings/$PAID_REF/pay" `
    -H "Content-Type: application/json" `
    -H "Authorization: Bearer $ATTENDEE_TOKEN" `
    --data-binary '@-'
```

A valid card changes the booking to `paid`:

```powershell
'{"paymentToken":"tok_success"}' |
  curl.exe -sS -X POST "http://localhost:3000/api/bookings/$PAID_REF/pay" `
    -H "Content-Type: application/json" `
    -H "Authorization: Bearer $ATTENDEE_TOKEN" `
    --data-binary '@-'
```

Paying again returns `409 INVALID_TRANSITION`, and the card is not charged twice.

## 11. Cancel a separate unpaid booking (attendee)

Make a second booking with a separate reference, then cancel it:

```powershell
$CANCEL_REF = ("{\"tierId\":\"$TIER_ID\",\"quantity\":1}" |
  curl.exe -sS -X POST http://localhost:3000/api/bookings `
    -H "Content-Type: application/json" `
    -H "Authorization: Bearer $ATTENDEE_TOKEN" `
    --data-binary '@-' |
  ConvertFrom-Json).reference

curl.exe -sS -X POST "http://localhost:3000/api/bookings/$CANCEL_REF/cancel" `
  -H "Authorization: Bearer $ATTENDEE_TOKEN"

curl.exe -sS "http://localhost:3000/api/events/$EVENT_ID"
```

The cancellation returns `200` with `"status":"cancelled"`, and the final event view shows the seats restored.

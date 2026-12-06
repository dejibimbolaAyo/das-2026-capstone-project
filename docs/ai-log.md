# AI log

Every time you give an AI tool a significant prompt, add an entry. Three lines each.
"Nothing was wrong" is allowed, but it is rarely true. Your instructor will read this.

## Build 2

### Prompt 1: Build 2 prompt (docs/build-2.md)
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

### Prompt 2:
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

## Build 3

### Prompt 1: Build 3 prompt (docs/build-3.md)
- **What I asked:** Add the architecture diagrams, booking state machine, Node HTTP router/server, configuration, startup script, and tests.
- **What came back:** A layered architecture document, explicit booking transitions, static-file HTTP server, `/health` route, startup configuration, and `node:test` coverage.
- **What was wrong (or "nothing"):** The first server draft relied on an implicit response/request property for HEAD handling and had redundant error-status logic; both were simplified. Added a regression test proving static requests cannot escape `public/`.

## Build 4

### Prompt 1: Build 4 prompt (docs/build-4.md)
- **What I asked:** The Build 4 prompt: an in-memory repository, event and booking services, a mock payment gateway, the API routes, `docs/api-examples.md` and API tests that start the real server.
- **What came back:** `src/repositories/memory.js`, `src/services/eventService.js`, `src/services/bookingService.js`, `src/lib/mockPaymentGateway.js`, `src/http/routes.js`, wiring in `src/server.js`, an error-code-to-status map in `src/http/app.js`, `docs/api-examples.md` and `test/api.test.js`.
- **What was wrong (or "nothing"):** In the Build 3 code, every DomainError came back as 400, so `SOLD_OUT` and `NOT_FOUND` would have had the wrong status; added one code-to-status map in `app.js`. The validation helpers lived privately inside `inventory.js`, so reusing them meant moving them to `src/domain/validation.js` rather than copying. Known gap left on purpose: two bookings at the same moment can both take the last seat (Build 5). *(My own review: add what you find when you read the code.)*
- **Rules I was unsure about:** whether `venue` is required (kept optional, as in Build 2); whether a stranger paying someone else's booking should get 403 or 404 (chose 403 `FORBIDDEN`); added `unpublish`, `GET /api/events/:id` and `GET /api/bookings/:reference`, which the prompt did not list but S04 and the curl examples need.

## Build 5

### Prompt 1: move to SQLite and reproduce the problem (docs/build-5.md)
- **What I asked:** `src/db/schema.sql` and `src/db/connection.js` on `node:sqlite`, a SQLite repository with the same methods as `memory.js`, `scripts/seed.js`, and `scripts/oversell-demo.js` firing 50 bookings at the last seat with `Promise.all`.
- **What came back:** The schema (users, events, ticket_tiers, bookings with PRIMARY KEY, FOREIGN KEY, UNIQUE and CHECK, including `CHECK (sold >= 0 AND sold <= capacity)`), `src/repositories/sqlite.js` with prepared `?` statements, the seed and oversell scripts, and `seed`/`oversell` in `package.json`.
- **What was wrong (or "nothing"):** The CHECK on `sold` did **not** catch the bug: every racing request saved `sold = 9 + 1 = 10`, so the column looked right while 50 bookings existed for 1 seat (a lost update). The demo had to count rows in `bookings`, not just read `sold`. SQLite also ignores FOREIGN KEY unless `PRAGMA foreign_keys = ON` is set on every connection. There is no signup yet, so bookings would fail their FOREIGN KEY on `users`; the repository inserts a bare user row the first time an id is seen (`INSERT OR IGNORE`).
- **Rules I was unsure about:** whether `users` should exist before Build 7 (kept it, with name, email and role empty for now).

### Prompt 2: fix it
- **What I asked:** Reserve seats with one atomic UPDATE and use the changed-row count; add `test/oversell.test.js`; show the demo before and after.
- **What came back:** `reserveSeats` and `releaseSeats` in both repositories, `bookingService.book` using `reserveSeats` instead of read-check-write, `cancel` using `releaseSeats`, and the oversell test. Demo before: 50 succeeded, 59 bookings for 10 seats. After: 1 succeeded, 49 `SOLD_OUT`, 10 bookings for 10 seats.
- **Why a lock variable or a second check does not work:** A second check reads the same stale number, because every request can read before any of them writes; checking twice only makes the gap smaller, not gone. A lock variable lives in one Node process, so a second server process (or a script writing to the same database) never sees it, and a forgotten unlock after an error blocks every later booking.
- **What was wrong (or "nothing"):** If saving the booking failed after the seat was taken, the seat stayed taken forever; added a `releaseSeats` in a `catch`. I checked that the test fails without the fix by putting the Build 4 lines back: all 4 oversell tests failed, then passed again with the fix. Known gap for Build 8: two cancel requests at the same moment could both pass the status check (refunds must release seats exactly once).



## Build 8

### Prompt 1: refunds, expiry and the waitlist, backend only (docs/build-8.md)
- **What I asked:** Read README.md, docs/user-stories.md, docs/build-8.md, src/ and test/, and give me an implementation plan first. Then implement Build 8 in the backend only (no React/UI changes): a refund policy based on time to the event, cancelling and refunding paid bookings with seats released exactly once, unpaid bookings that expire, a waitlist with timed offers, and tests for every rule. Follow real payment flows even though the gateway is fake, keep the code clean with comments only where needed, and do not invent rules the instructions do not give.
- **What came back:** `src/lib/clock.js`, `src/domain/refundPolicy.js` (100% at 7+ days, 50% at 2+ days, else 0, floored to whole cents), `src/services/seatService.js` and `waitlistService.js`, `src/jobs/maintenance.js` (run on a timer by the server), a refund on the mock gateway, a compare-and-set `transitionBooking` in both repositories, a `waitlist_entries` table, new routes (`GET /api/bookings/:ref/refund`, `POST/GET /api/waitlist`, `POST /api/waitlist/:id/accept`), OpenAPI and docs updates, and tests for each rule that run against both the SQLite and in-memory repositories.
- **What was wrong (or "nothing"):**
  - The first plan included React UI work and a made-up 15-minute offer time. The UI is not my part of the project, and docs/build-8.md gives no times for the hold or the offer. I told the AI to follow the instructions and not invent rules. The values are now named settings in `src/config.js`: 10 minutes to pay (matches what the frontend already assumes) and 30 minutes for an offer, based on how ticketing sites usually work. I still need to confirm them with my instructor.
  - The Build 4 `cancel()` and `pay()` read the booking and then overwrote its status. Two cancels at the same moment could both release the seats, and a payment that finished just after the expiry job could turn a cancelled booking back into `paid` with the seat already resold. Both now use one atomic compare-and-set (`UPDATE ... WHERE status = ?`), and a payment that loses that race is refunded.
  - `BOOKING_EXPIRED` could not work as first designed: an expired booking is stored as `cancelled`, which looks the same as one the user cancelled. I added an `expired_at` column so the two can be told apart.
  - An existing test asserted "paid bookings cannot be cancelled yet". Build 8 reverses that rule, so I replaced it. The new refund tests use a clock I control, because the old tests use a fixed event date that would break once the date passes.
  - Two of the new waitlist tests were wrong at first because of the test setup (an unpaid booking in the setup also expired, and a payment in the setup counted as a charge). The code was right, so I fixed the tests.
  - I checked that the concurrency tests actually catch the bug: with the compare-and-set removed, they failed on both repositories, and they pass again with it restored.
- **Rules I was unsure about:**
  - Booking status when a paid cancel refunds 0%: I used `cancelled` (and `refunded` only when money goes back).
  - The waitlist is strict first-in-first-out: if the first person wants more seats than are free, nobody behind them jumps ahead.
  - Accepting an offer creates a normal unpaid booking and does not charge automatically, so the person pays through the usual pay endpoint.
  - Joining the waitlist for more seats than the tier will ever have is rejected, otherwise that person would block the line forever.
  - The timings above (10 minutes to pay, 30 minutes for an offer, and checking every 30 seconds).
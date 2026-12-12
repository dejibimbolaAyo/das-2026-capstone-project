# AI log

Every time you give an AI tool a significant prompt, add an entry. Three lines each.
"Nothing was wrong" is allowed, but it is rarely true. Your instructor will read this.

## Build 1

### Prompt 1: understand and run the domain core (docs/build-1.md)

- **What I asked:** How to set up and run Build 1, what the demo and benchmark output mean, and how to explain Array.find versus Map.get.
- **What came back:** Setup steps, an explanation that the demo shows booking, sold-out, waitlist and cancellation, and that Array.find is O(n) while Map.get is O(1).
- **What was wrong (or "nothing"):** Nothing was wrong. I checked it by running the benchmark. At 100,000 bookings Array.find took 928 ms and Map.get 0.77 ms. After doubling BOOKINGS to 200,000, Array.find took 1,994 ms and Map.get 0.84 ms. Array.find roughly doubled because it scans the list, and Map.get stayed flat because it looks up by key.

## Build 2

### Prompt 1: Build 2 prompt (docs/build-2.md)

- **What I asked:**
  Which tests and files cover the Build 2 "Done when" list (search, filter, sort, user stories, tests).
- **What came back:**
  That the "event search" and "mergeSort" test groups cover search, filtering and sorting, and that acceptance criteria are in build-2.md and docs/user-stories.md.
- **What was wrong (or "nothing"):**
  Nothing was wrong. I ran npm test myself: 290 passed, 0 failed. The code was already in the repo, so my work was reviewing and verifying it, not writing it.

## Build 3

### Prompt 1: Build 3 prompt (docs/build-3.md)

- **What I asked:**How to run and verify Build 3: the /health route, the static server, and the booking state machine.
- **What came back:** Steps to start the server and call /health, which tests cover the state machine, router and static files, and which files to read.
- **What was wrong (or "nothing"):** npm start failed at first with "TICKET_SECRET must be set to a random string of at least 16 characters", because a laters build made the secret required. I set $env:TICKET_SECRET in the terminal and the server started. Invoke-RestMethod http://localhost:3000/health then returned a JSON reply, and npm test passed.

## Build 4

### Prompt 1: Build 4 prompt (docs/build-4.md)

- **What I asked:** The Build 4 prompt: an in-memory repository, event and booking services, a mock payment gateway, the API routes, `docs/api-examples.md` and API tests that start the real server.
- **What came back:** `src/repositories/memory.js`, `src/services/eventService.js`, `src/services/bookingService.js`, `src/lib/mockPaymentGateway.js`, `src/http/routes.js`, wiring in `src/server.js`, an error-code-to-status map in `src/http/app.js`, `docs/api-examples.md` and `test/api.test.js`.
- **What was wrong (or "nothing"):** In the Build 3 code, every DomainError came back as 400, so `SOLD_OUT` and `NOT_FOUND` would have had the wrong status; added one code-to-status map in `app.js`. The validation helpers lived privately inside `inventory.js`, so reusing them meant moving them to `src/domain/validation.js` rather than copying. Known gap left on purpose: two bookings at the same moment can both take the last seat (Build 5). _(My own review: add what you find when you read the code.)_
- **Rules I was unsure about:** whether `venue` is required (kept optional, as in Build 2); whether a stranger paying someone else's booking should get 403 or 404 (chose 403 `FORBIDDEN`); added `unpublish`, `GET /api/events/:id` and `GET /api/bookings/:reference`, which the prompt did not list but S04 and the curl examples need.

### Prompt 2: group review of Build 4 (docs/build-4.md)

- **What I asked:** How to run the Build 4 API and check the create, publish, book and pay flow.
- **What came back:** Steps to start the server, open /docs, and follow docs/api-examples.md with curl.
- **What was wrong (or "nothing"):** The curl examples did not work in PowerShell, where curl is a different command and the multi-line examples need bash. I used the /docs page instead and signed up a test attendee (POST /api/auth/signup), which returned 201 Created with a token and no password in the reply. I also ran npm test, where the S02 to S07 API tests passed.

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

## Build 9

### Prompt 1: QR tickets, check-in, security and CI, backend (docs/build-9.md)

- **What I asked:** I gave the AI the Build 9 prompt from docs/build-9.md as it is (after README.md, docs/user-stories.md, docs/build-9.md, src/, public/ and test/): the signed ticket token, the QR code on a tickets page, the check-in service, route and page for staff, security headers, rate limiting, the CI workflow, the security checklist and `.env.example`, and tests for forged, duplicate, cancelled, wrong-role and simultaneous scans.
- **What came back:** `src/lib/ticketToken.js` (HMAC-SHA256 token holding only the booking reference and paid time, compared in constant time), `src/services/checkinService.js` and `staffService.js`, `POST /api/checkin`, `GET /api/bookings/:reference/ticket`, staff assignment per event, `src/http/securityHeaders.js`, `src/lib/rateLimit.js`, `.github/workflows/ci.yml`, `.env.example`, `docs/security-checklist.md`, OpenAPI and docs updates, and tests (forged code, duplicate scan, refunded and cancelled codes, wrong event, wrong role, 20 simultaneous scans).
- **What was wrong (or "nothing"):** I read the result against the prompt, item by item. Two things do not match it:
  - Items 2 and 3 ask for a QR code on `tickets.html` and a `public/checkin.html` page that uses the vendored `public/js/qr.js`. None of these exist: `public/` has no ticket or check-in page, and the React app (`event-ui/`) has none either. Only the backend half was delivered (the token, `GET /api/bookings/:reference/ticket`, `POST /api/checkin`). The path "attendee sees a QR code, staff scans it" could only be tried by hand in the separate `sample-frontend/` pages from Prompt 2.
  - Item 1 says the ticket secret must have no default value. Only `startServer` enforces that (it refuses to start without `TICKET_SECRET`, or if it equals `AUTH_SECRET`). `createTicketingServer` still falls back to a random secret so tests and scripts work. That is safe for the real server but is not literally "no default".
- **Rules I was unsure about:**
  - Whether a ticket should stop working at some point. The docs give no rule and an event has no end time, so a paid booking's code stays valid until it is used or cancelled. I still need to confirm this with my instructor.
  - Staff can only check in people at events an organizer has assigned them to. The docs do not say how staff are assigned, so I used `POST /api/events/:id/staff` by the organizer, by email, for existing staff accounts only.

### Prompt 2: sample frontend pages to test Builds 8 and 9 by hand

- **What I asked:** Real pages I can click through for the whole flow: register and log in, create and publish an event, book, pay, see the ticket as a QR code, and scan it as staff. Not a list of endpoints. Kept in its own folder (`sample-frontend/`) so it does not clash with the React app (`event-ui/`) that a teammate is changing.
- **What came back:** `sample-frontend/`, a small server that runs the real backend with its own database and a clock that can be moved forward, plus pages for register, log in, events, booking and paying, ticket QR, organizer tools, waitlist offers and staff scanning (camera, uploaded picture, or pasted token). I ran the whole path in a headless browser: declined card, paid card, QR scan admitted, second scan rejected, a forged token rejected, waitlist offer accepted, unpaid booking expired after moving the clock.
- **What was wrong (or "nothing"):**
  - The first version was a console that only listed the backend endpoints with buttons. That was not what I asked for: I wanted the screens a person would use. I had to explain it in my own words before the AI built the right thing.
  - The organizer page loaded all 2,004 events of the demo organizer and asked for the staff of each one: 2,006 requests, and the page froze. It now shows 10 at a time.
  - The tier form had unlabeled boxes, so "Publish" looked broken ("add at least one ticket tier") when I had not added a tier. The fields now have labels.
  - The pages first used an empty database of their own, so I saw no events even though `data/ticketing.db` had 2,004. They can now use that database (`SAMPLE_DB`), and `--fresh` is refused in that mode so it cannot erase it.
  - My own test logins hit the login rate limit (10 in 15 minutes), which is Build 9 working as designed.
- **Rules I was unsure about:** whether the pages belonged in the React app or in a separate folder. I chose a separate folder so a teammate's changes in `event-ui/` do not conflict; it is not part of the backend.

### Prompt 3: add paging to every list that can grow

- **What I asked:** Look at each endpoint, and add pagination only where the response grows with the data. Do not add it where it is not needed.
- **What came back:** Paging (`?limit=` 1 to 100, default 20, and `?offset=`; the answer has `total`, `limit` and `offset`) on `GET /api/my/events`, `GET /api/bookings` and `GET /api/waitlist`, done in the database query with a separate count, in both the SQLite and the memory repository. `GET /api/events` already had it. Not paged on purpose: an event's staff list and a staff member's assigned events (an organizer builds them by hand and they stay small), and single-item calls. OpenAPI, `docs/openapi.json`, `docs/api-examples.md` and 16 new tests (`test/pagination.test.js`) were added; all 388 tests pass.
- **What was wrong (or "nothing"):**
  - My events used to be listed oldest first. With paging that puts a new event on the last page, so the list is now newest first, the same as bookings and the waitlist.
  - The React app (`event-ui`) reads `{ bookings }` and `{ events }`. Those keys still work, but without a `limit` it now gets only the first 20. It needs its own paging, which I did not change because it is a teammate's folder.
  - The Events page in the sample frontend asked for 50 and had no Next button, so it said "Showing 50 of 1851" and stopped. I added Previous and Next.
- **Rules I was unsure about:** the default page size (20) and the maximum (100) were taken from the existing events search, not from the instructions.

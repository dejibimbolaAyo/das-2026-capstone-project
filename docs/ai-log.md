# AI log

Every time you give an AI tool a significant prompt, add an entry. Three lines each.
"Nothing was wrong" is allowed, but it is rarely true. Your instructor will read this.



## Build 1

### Prompt 1: Domain walkthrough and testing

- **What I asked:** Explain the domain modules, including errors, IDs, inventory, the linked-list waitlist queue, validation, sorting and event search. Explain the demo, benchmark and automated tests.
- **What came back:** Step-by-step explanations of the JavaScript implementation, FIFO queues, Maps, Big O, Merge Sort, event filtering, booking operations and Node.js testing.
- **What was wrong (or needed further review):** The Build 1 demo permits booking while an event is still a draft because `bookTickets()` does not check publication status. The waitlist offer function removes and returns the next request but does not create a booking or reserve seats. These are important limitations to review against later build requirements.



## Build 2

### Prompt 1: Build 2 prompt (docs/build-2.md)

- **What I asked:** Implement event search, filtering by text, city, date range and maximum price; implement stable merge sort for date, price and availability; support event publishing and public event summaries; and add automated tests using `node:test` and `node:assert/strict`.
- **What came back:** The merge sort implementation, event search and filtering functions, event summaries, publishing functionality, and automated tests covering event creation, ticket tiers, publishing, searching, sorting and booking.
- **What was wrong (or "nothing"):** The initial implementation did not include an unpublish function, even though S04 required organizers to take published events offline without deleting them. Added `unpublishEvent()` and tests for successful unpublishing and invalid state transitions. Also strengthened the event-search tests to cover fractional prices and placed the invalid end-date assertion inside the named test.

### Prompt 2: Build 2 review and test corrections

- **What I asked:** Review the implementation against the Build 2 acceptance criteria, identify missing test coverage, and verify that the original lists remain unchanged during filtering and sorting.
- **What came back:** A review of the S02, S03, S04, S05 and S06 requirements, additional validation coverage for fractional maximum prices, and confirmation that the full test suite passed.
- **What was wrong (or "nothing"):** The negative-price test did not prove that fractional prices were rejected. The invalid `to` date assertion was initially outside a named test. Both were corrected. Final test run: 198 tests passed, 0 failed.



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


## Build 7

### Prompt 1: Authentication, organizer dashboard and attendee tickets

- **What I asked:** Implement real user signup and login, password hashing, signed authentication tokens, role-based access, an organizer dashboard for event and ticket-tier management, an attendee My Tickets page, and frontend integration with the REST API.
- **What came back:** Password hashing and token authentication, protected API routes, organizer event creation and publishing, attendee booking and payment screens, session management, and booking history. The browser workflows were manually tested, including declined payment and successful retry.
- **What was wrong (or "nothing"):** The first organizer signup redirected to a dashboard page that had not yet been created. The organizer dashboard also needed to read the events from the correct `result.events` response property. These issues were corrected. Final automated test run: 198 tests passed, 0 failed. Browser testing confirmed the organizer and attendee workflows.

## Build 8

### Prompt 1: Refunds, waitlist and booking expiry

- **What I asked:** Implement an injectable clock, refund policy, paid booking cancellation with exactly-once seat release, timed waitlist offers, unpaid booking expiry, maintenance jobs, API routes, frontend integration and automated tests for the Build 8 user stories.
- **What came back:** Refund calculations with 100%, 50% and 0% refund boundaries; mock payment gateway refunds; atomic booking cancellation; SQLite and memory repository waitlist operations; FIFO waitlist offers; timed offer expiry; unpaid booking maintenance; and frontend refund, waitlist and countdown functionality.
- **What was wrong (or needed further review):** The in-memory waitlist initially sorted entries with identical timestamps using random IDs, which could produce the wrong FIFO order. This was corrected by preserving insertion order. The SQLite implementation uses creation order and row order. The frontend also needed to disable acceptance when an offer expired and refresh the offer status. These behaviours were corrected and manually checked in the browser.
- **Testing and verification:** Refund boundary tests, repeated cancellation tests, waitlist service and repository tests, maintenance tests, API tests and the full automated suite passed. The latest full test run reported 238 tests passed and 0 failed. Browser testing confirmed waitlist registration, countdown expiry, offer handover from ATTENDEE 4 to the next attendee, and successful acceptance and payment.
- **Debugging method:** Reproduced the FIFO issue, inspected repository ordering, corrected the ordering behaviour, reran focused tests, then reran the full suite. Also tested timed offer expiry and verified that the next attendee received the released seat.
- **Rules I was unsure about:** No unresolved refund percentage or timing boundary remained. The policy uses 100% at 7 days or more, 50% from 2 days up to less than 7 days, and 0% under 2 days. An exact boundary belongs to the better refund tier.


## Build 9

### Prompt 1: Signed QR tickets, staff check-in and security

- **What I asked:** Implement signed QR ticket tokens, staff-only check-in, rejection of forged, refunded, wrong-event and repeated tickets, atomic check-in, HTTP security headers, rate limiting, and automated CI.
- **What came back:** HMAC-SHA256 ticket signing and verification, QR generation on paid tickets, a staff check-in page, atomic SQLite check-in, security headers, per-IP rate limits, security documentation and a GitHub Actions workflow.
- **What was wrong (or needed further review):** The first browser security review showed that the Scalar API documentation page uses inline styles and an external source-map connection, which the strict Content Security Policy blocked. We reviewed the CSP rather than weakening it blindly. Manual refund testing also exposed a limitation in the mock payment gateway: charge records are held in memory, so restarting the server loses them while SQLite still retains the booking. The old booking then cannot be refunded because its charge is no longer available in the gateway.

### Prompt 2: Build 9 verification and corrections

- **What I asked:** Verify ticket generation, staff check-in, duplicate scans, forged tokens, security headers, rate limiting and the complete automated test suite.
- **What came back:** Browser checks confirmed successful check-in, rejection of a repeated scan with the original check-in time, and rejection of an edited ticket token. Automated tests cover refunded tickets, wrong-event tickets, attendee access denial and simultaneous scans.
- **What was wrong (or needed further review):** The first review identified that the mock gateway lost charge records after a server restart. This was subsequently fixed in Prompt 3 by adding persistent SQLite storage for new charges and refunds. Existing payments whose gateway records had already been lost before the fix remain a known limitation. A later security review found that `/docs` received the strict application CSP while `/docs.html` received the documentation-specific CSP. Updated the policy selection so both paths receive the documentation-specific policy, added automated regression tests for both paths, and confirmed that `/docs` loads correctly in the browser.
- **Testing and verification:** The final full test run reported 263 tests passed, 0 failed, across 52 suites. The local GitHub Actions workflow was created to run `npm ci` and `npm test` on pushes and pull requests. No GitHub push or pull request was performed.


### Prompt 3: Persistent mock payment records

- **What I asked:** Fix the mock payment gateway losing charge and refund records after a server restart, while preserving existing payment and refund behaviour.
- **What came back:** Added SQLite tables for mock charges and refunds, repository methods for persistent payment storage, transactional refund validation, and optional persistent storage in the mock payment gateway.
- **What was wrong (or needed further review):** The first persistence test exposed a missing `findMockRefundByKey` repository method. This was added, and the test then passed. Browser testing also revealed that the original ticket-signing secret had not been saved, requiring new secrets and fresh ticket tokens.
- **Testing and verification:** All 264 tests passed across 52 suites. A new paid booking was created, the server was restarted, and the booking was successfully refunded afterward. The previous `Charge not found` problem was resolved for newly persisted payments.
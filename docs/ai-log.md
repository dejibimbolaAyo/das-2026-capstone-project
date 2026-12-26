# AI log

Every time you give an AI tool a significant prompt, add an entry. Three lines each.
"Nothing was wrong" is allowed, but it is rarely true. Your instructor will read this.

## Build 1

### Prompt 1: Implementation review
- **What I asked:** Explain the Build 1 implementation and identify every rule that must hold for booking, cancellation, waitlisting, and reference lookup.
- **What came back:** An implementation walkthrough based on `src/domain/inventory.js`, `src/domain/waitlistQueue.js`, `src/domain/ids.js`, `src/domain/errors.js`, `scripts/demo.js`, and `scripts/benchmark-lookup.js`.
- **What was wrong (or "nothing"):** Nothing in the summary. The review found an existing Build 1 edge case: `offerNextOnWaitlist` will not bypass a head-of-line request that exceeds the currently available seats. No implementation changes.

## Build 2

### Prompt 1: Event search and sorting
- **What I asked:** Add event search and filters, stable merge sorting without `Array.sort`, automated tests, and Build 2 user-story acceptance criteria.
- **What came back:** Pure search and sorting functions, a Node built-in test suite, and documentation for the filter and sorting rules.
- **What was wrong (or "nothing"):** Two events without ticket tiers both have no price. Comparing their infinite price values by subtraction produces `NaN`, which breaks the stable ordering. I changed the comparator to explicitly return equality for equal values and added a regression test. All six tests pass with Node v26.13.1.

### Prompt 2: Summary-based event search
- **What I asked:** Follow the Build 2 AI prompt and change search to `filterEvents`, summary-based `sortEvents`, and `searchEvents`, while keeping `summarizeEvent`.
- **What came back:** The existing inventory already had `publishEvent`, `listEventSummaries`, and the merge-sort helper; I adapted search and sorting to those summaries and expanded the acceptance tests.
- **What was wrong (or "nothing"):** The earlier search API used events plus a tier `Map`, returned plain `TypeError`s for invalid criteria, and accepted impossible calendar dates in inventory creation. The package file also had duplicate `test` keys. I changed the API to raise `DomainError('VALIDATION', ...)`, validate real ISO calendar dates, and keep one Node test command.

## Build 3

### Prompt 1: Architecture, state machine, and server skeleton
- **What I asked:** Implement the Build 3 architecture diagrams, booking state machine, Node HTTP router/server, static-file serving, configuration, start script, and tests without changing existing behavior.
- **What came back:** A domain state machine, parameterized router, HTTP app, server entry point, public page, architecture diagrams, and tests.
- **What was wrong (or "nothing"):** Copilot first created files in the wrong folder (one level above my project), then deleted and recreated them, leaving stray empty folders that I removed. It also changed Build 2 files it did not list in its summary, including replacing the random-data sorting test with a weaker one, so I restored the original with git restore. It fixed a date-validation bug in `eventSearch.js` and added tests for it. After these checks the 44-test suite passes and /health returns ok.

## Build 4

### Prompt 1: Working in-memory REST API
- **What I asked:** Add the repository, event and booking services, mock payment gateway, REST routes, PowerShell-compatible API examples, and real-server API tests.
- **What came back:** In-memory repository and services, HTTP route integration, mock payment behavior, API documentation, and test coverage for payment and booking operations.
- **What was wrong (or "nothing"):** (1) Copilot first wrote its service files into the wrong folder, one level above my project, then deleted and recreated them. (2) The shared state machine allows paid to cancelled, but Build 4 only allows cancelling unpaid bookings; the tests caught this and it added a service-level check. (3) The curl examples it wrote failed in Windows PowerShell because the escaped quotes in the JSON were mangled, so I rewrote them to use body.json files and PowerShell variables, and ran every example myself. (4) An old server was still running on port 3000, so I stopped it before testing. (5) The prompt does not specify HTTP status codes, so it chose 400 for validation or bad JSON, 404 for missing resources, 403 for wrong owner, 402 for a declined payment and 409 for state conflicts and sold-out. After these checks all 48 tests pass and every example works.

## Build 5

### Prompt 1: SQLite and overselling reproduction
- **What I asked:** Move the repository to SQLite with a schema, parameterized repository, seed script and overselling demo, while not adding the overselling fix or changing tests.
- **What came back:** A node:sqlite schema and connection, a complete SQLite repository, seed and oversell scripts, persistent default app storage, and database ignore rules.
- **What was wrong (or "nothing"):** Nothing yet; the overselling fix is intentionally not included. Running the demo reproduced the problem as 50 successful bookings and 0 `SOLD_OUT` responses. The database tier reported 1 seat sold because each stale in-memory tier value was saved as sold 1 rather than incremented atomically. The remaining rule uncertainty is how Node 22.13 exposes sqlite concurrency APIs, so the implementation uses the available synchronous node:sqlite API and validates it with the repository's Node 26.13.1 runtime.

### Prompt 2: Atomic overselling fix
- **What I asked:** Reserve seats with one atomic SQLite `UPDATE`, use its changed-row count as the booking result, add a 50-request concurrency test, and explain why locks and double checks fail.
- **What came back:** A parameterized `UPDATE` that increments `sold` only when enough capacity remains and a concurrency test covering exactly one success and 49 `SOLD_OUT` failures.
- **What was wrong (or "nothing"):** A lock variable can only coordinate JavaScript callbacks and cannot make the database reservation itself atomic across processes or connections. Checking availability first and updating second is also unsafe because another request can reserve capacity between those two statements.
- **What else was wrong, and what I checked:** (1) Copilot again created files in a parent folder and had to clean them up. (2) It changed the oversell demo to count booking rows, because the tier sold value stayed at 1 and hid the bug; I checked the demo output myself. (3) When a tier does not exist, the new reserveSeats code reports SOLD_OUT where NOT_FOUND would be more accurate. (4) I proved the test works by temporarily renaming reserveSeats so the old unsafe path ran: oversell.test.js failed with 50 !== 1, then I restored the fix and all 49 tests passed. (5) I restarted the server and the seeded events were still there, so data survives a restart.

## Build 6

### Prompt 1: Frontend on mock data
- **What I asked:** Implement the Build 6 browser screens and mock API, with accessible event filters, booking and payment, plus a sold-out tier, an easy declined-payment control, and a 10-minute seat hold.
- **What came back:** A plain HTML/CSS/ES-module frontend, an in-memory mock API, and focused tests, all outside `src/`.
- **What was wrong (or "nothing"):** The existing server has no single-event API route, so the browser adapter needed a local `getEvent` implementation. Review also confirmed the decline option must leave the pending booking intact for retry; I verified this in the mock API test. The timer and mock reservations both use the same 10-minute expiry.
- **What else was wrong, and what I checked:** (1) Copilot first read files from wrong folder paths before finding the right project folder, so I checked that nothing was created above my project. (2) It replaced the Build 3 page public/index.html with the new events page, so I ran the full test suite to make sure the old tests still passed: 53 tests pass. (3) Because the server has no single-event route, getEvent only works on mock data; in Build 7 api.js must be switched to the real API and a route for one event may need to be added. (4) I tried the site in my own browser: search, city filter and sort work, the sold-out tier is marked and disabled, checkout shows a countdown, and a declined card shows an error and allows a retry.


## Build 7

### Prompt 1: Login, roles and a connected app
- **What I asked:** Follow the Build 7 AI prompt: scrypt password hashing, signed HS256 tokens, signup, login and me routes, guards that replace the x-user-id header, ownership checks, a fetch-based frontend with login, my tickets and organizer pages, and tests.
- **What came back:** The auth libraries, auth service, guards, new routes (signup, login, me, one event, my bookings, my events), a fetch client in public/js/api.js with a session file, three new pages, and tests. All 61 tests pass.
- **What was wrong (or nothing):** (1) The prompt says another person's booking should return NOT_FOUND, but the S13 acceptance criteria say FORBIDDEN. Copilot followed the prompt, and one test now expects 404. I have asked my instructor which one is wanted and did not change the code. (2) test/frontendApi.test.js tested the old mock API, so Copilot rewrote it to test the real fetch client; no test was weakened, and oversell.test.js still proves 50 bookings for one seat give exactly 1 success. (3) During its own browser test Copilot found a price rounding bug and fixed it. (4) It read files from the main repo folder one level above my project; I checked that nothing was created there. (5) The token secret comes from the JWT_SECRET environment variable and is not written in the code. (6) I tried the whole path in my own browser: signed up as an organizer, created an event and a tier, published it, signed up as an attendee, booked, paid, and saw the booking under My tickets.

## Build 8

### Prompt 1: Clock, refund policy, paid cancellation and refund tests
- **What I asked:** Add a controllable clock, the pure refund policy, compare-and-set paid cancellation, exactly-once seat release and refund, boundary tests and cancellation replay tests. Do not add waitlists, maintenance or UI, and do not change existing tests.
- **What came back:** Clock and refund-policy modules, gateway refund support, repository compare-and-set/release methods, service cancellation logic, SQLite schema migration support, and focused refund/cancellation tests.
- **What was wrong (or "nothing"):** Existing `test/api.test.js` still contains a paid-cancellation assertion that expects `INVALID_TRANSITION`, which directly conflicts with the Build 8 paid-refund requirement. I did not change or weaken that existing test; the implementation follows the new requirement and I will report the suite conflict after running `npm test`.

### Prompt 2: Waitlist offers, maintenance expiry, and UI
- **What I asked:** Implement timed waitlist offers and join/accept routes, maintenance expiration with exactly-once seat release and `BOOKING_EXPIRED`, plus refund previews, waitlist join actions, and offer countdown/accept UI.
- **What came back:** Seat and waitlist services, maintenance job, new API routes, clock-controlled booking hold fields, UI API helpers and ticket/event controls, with focused waitlist and maintenance tests.
- **What was wrong (or "nothing"):** The first implementation needed careful expired-offer handling so that an expired offer does not release a seat already held or passed to the next person. The accept path now distinguishes an already-expired offer from a deadline-expired active offer and does not double-release seats.

### Prompt 3: Review notes and extra tests
- **What I asked:** After reviewing Prompts 1 and 2, I asked Copilot to update the obsolete paid-cancellation assertion in test/api.test.js, and to add three-person waitlist tests (A, B, C), a test that the maintenance job leaves paid bookings alone, and a BOOKING_EXPIRED test.
- **What came back:** The old assertion now checks a 200 response, status refunded, a full refund for an event in 2030, seats released once and a rejected second cancel. The new tests cover offers passing from A to B to C, a paid booking unchanged by the job, and BOOKING_EXPIRED. All 74 tests pass.
- **What was wrong (or nothing):** (1) The Build 4 test expecting INVALID_TRANSITION for a paid cancel was obsolete, so I replaced it with a test of the new refund behaviour and a far-future date so it does not depend on today. (2) The waitlist and its offers are kept in the server's memory only, so offers are lost on a restart even though bookings are in the database; this is a known limit and should move to the database. (3) The instructions did not name the accept route, so Copilot made two, /api/waitlist/:offerId/accept and /api/waitlist/offers/:offerId/accept. (4) Cancelling at or after the event start throws EVENT_STARTED; I have asked my instructor if that is the wanted behaviour. (5) Copilot moved a return statement into the wrong place in app.js and broke the server; the tests caught it. (6) The database schema now allows the refunded status and migrates an older database file. (7) The debugging exercise file was not in my repository, so I asked my instructor for it.

## Build 9

### Prompt 1: Signed tickets, check-in, and security
- **What I asked:** Follow the Build 9 prompt for signed ticket codes, staff check-in, security headers, rate limiting, CI, tests, and security documentation. Skip the QR image because `public/js/qr.js` is unavailable; show the signed code as selectable text instead.
- **What came back:** HMAC-SHA256 ticket tokens with a separate environment secret, atomic single-use check-in, a staff check-in page, security headers and IP rate limits, a GitHub Actions workflow, a security checklist, and tests for forged, repeated, cancelled, wrong-role, wrong-event, and concurrent scans.
- **What was wrong (or "nothing"):** The requested QR encoder was not present, so I did not generate or add one; users can select and paste the signed ticket text into staff check-in. Public signup previously allowed callers to set their own role to staff, so I restricted self-service signup to attendee and organizer; staff accounts now require trusted provisioning. The app has no staff-to-event assignment model, so any staff account can select an event; ticket/event matching is checked on every scan. Secrets are read from environment variables and no real secret values are included in `.env.example`.

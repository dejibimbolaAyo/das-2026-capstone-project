# AI log

Every time you give an AI tool a significant prompt, add an entry. Three lines each.
"Nothing was wrong" is allowed, but it is rarely true. Your instructor will read this.

## Build 2


### Prompt 1: Build 2 prompt (docs/build-2.md)
- **What I asked:** I gave the AI agent `docs/build-2.md` and asked how to solve it. I asked for the Build 2 work: a merge sort I could explain, publish and unpublish, search, filter and sort, and tests for every story.
- **What came back:** `src/domain/sorting.js` (a stable merge sort), `publishEvent`, `unpublishEvent` and `listEventSummaries` in `inventory.js`, `src/domain/eventSearch.js` (`filterEvents`, `sortEvents`, `searchEvents`), three test files and an `npm test` script. The AI agent ran all 33 tests, and to check they catch bugs it broke the stability rule on purpose and the stability test failed.
- **What was wrong (or "nothing"):** The code ran, but I found these gaps. `bookTickets` still does not check that an event is published, although S06 says "a published event"; I left it because it would break the Build 1 demo. `userId` is not validated and reference lookup is case-sensitive, both left over from Build 1. My own mistakes while applying it: I first put the tests in `src/tests` instead of `test`, so `git add` failed, and my first commit left out `inventory.js`. I fixed both and committed again.
- **Rules I was unsure about:** `unpublishEvent` was not in the prompt, but S04 needs it, so it was added. Publishing an already-published event, or unpublishing a draft, gives `INVALID_STATE`. A date-only `to` means the end of that day in UTC. My three S04 criteria are in `docs/build-2.md`.

## Build 3

### Prompt 1: Build 3 prompt (docs/build-3.md)
- **What I asked:** I gave the AI agent `docs/build-3.md` and asked for the Build 3 work on top of my Build 2: an architecture document with three diagrams, the booking life cycle as an explicit state machine, a router and a web server on `node:http` only with `/health` and static files, a config and start script, and tests.
- **What came back:** `docs/architecture.md`, `src/domain/bookingStateMachine.js`, `src/http/router.js`, `src/http/app.js`, `src/config.js`, `src/server.js`, `public/index.html` and four test files. `npm test` passes 98 tests and `npm start` answers `/health`. The AI agent checked the tests by breaking the code on purpose (removing the folder-escape checks, leaking an error message, allowing a cancelled booking to be paid), and the tests failed each time.
- **What was wrong (or "nothing"):** [write what YOU find when you read the code. One real thing the AI agent found itself: it left an unused export in `router.js`, which it removed.]
- **Rules I was unsure about:** A wrong method on a known path is 405 with an `Allow` header. A path that tries to escape `public/` gets 404, not 403, so it does not confirm the file exists. Bodies over 1 MB are refused with 413. Services and repositories are described in the architecture doc but arrive in Build 4.

## Build 4

### Prompt 1: Build 4 prompt (docs/build-4.md)
- **What I asked:** I gave the AI agent `docs/build-4.md` and asked for the Build 4 work on top of my Build 3: an in-memory repository, event and booking services that reuse the domain rules, a mock payment gateway, the API routes, `docs/api-examples.md` and API tests that start the real server.
- **What came back:** `src/repositories/memory.js`, `src/services/eventService.js` and `bookingService.js`, `src/lib/mockPaymentGateway.js`, `src/http/routes.js`, `src/compose.js`, `src/domain/validation.js`, `docs/api-examples.md` and three test files. `npm test` passes 133 tests and every curl example works. The AI agent checked the tests by breaking the code on purpose (skipping the state machine, letting anyone pay, forgetting to release seats on cancel, treating a declined card as paid), and the tests failed each time.
- **What was wrong (or "nothing"):** The booking code reads the seats, checks them and then writes, so two bookings at the same moment can both take the last seat. The AI agent tried it: 20 bookings succeeded for 1 seat. I left it on purpose because the prompt says no locks yet, and Build 5 fixes it. [Add what YOU find when you read the code.]
- **Rules I was unsure about:** The prompt did not list `unpublish`, `GET /api/events/:id` or `GET /api/bookings/:reference`, but the stories need them, so they were added. Only the organizer can add tiers or publish (403 otherwise), and only the person who made a booking can see or pay it. A booking can only be paid with a token like `tok_success`; a card number is refused. A declined card is status 402. A paid booking cannot be cancelled until refunds exist. Booking a draft event is `INVALID_STATE`.


## Build 5

### Prompt 1: Build 5 task (docs/build-5.md)
- **What I asked:** Step-by-step instructions to swap the in-memory repository for SQLite using `node:sqlite` (zero external packages), add `reserveSeats`/`releaseSeats` to prevent the overselling race condition (S08), add seed and oversell demo scripts, and write concurrency tests.
- **What came back:** `src/db/schema.sql`, `src/db/connection.js`, `src/repositories/sqlite.js`, updated `src/repositories/memory.js` and `src/services/bookingService.js`, updated `config.js`, `server.js`, and `package.json`, plus `scripts/seed.js`, `scripts/oversell-demo.js`, and `test/oversell.test.js`. All 136 tests pass and `npm run oversell` shows 1 booking succeeding and 49 returning `SOLD_OUT` for the last seat.
- **What was wrong (or "nothing"):** My `build-5` branch initially didn't have the Build 4 service files because Build 4 had been committed on `build-3`, and I had an extra space in `" scripts"` in `package.json` that caused `npm test` to fail.
- **What I changed:** Merged the Build 4 commits into `build-5`, fixed the `"scripts"` key in `package.json`, and verified all 136 tests and the oversell demo pass.

## Build 6

### Prompt 1: Build 6 frontend UI
- **What I asked:** A browser frontend in `public/` (`index.html`, `styles.css`, `app.js`) wired to the existing REST API routes and `x-user-id` header for browsing/filtering events, booking tickets, paying/cancelling bookings, and creating/publishing events in an Organizer Studio.
- **What came back:** Complete `public/index.html`, `public/styles.css`, and `public/app.js` using vanilla HTML/CSS/JS with zero external dependencies, served directly by `src/server.js`.
- **What was wrong (or "nothing"):** Nothing—the UI connected cleanly to the SQLite-backed API after seeding the database.
- **What I changed:** Verified the live site at `http://localhost:3000` and confirmed all 136 automated tests still pass.

## Build 7

### Prompt 1: Authentication, roles, and connected frontend
- **What I asked:** Password hashing (`scrypt`), signed Bearer tokens (`HMAC-SHA256`), signup/login endpoints, role-based access control (`attendee`, `organizer`, `staff`), `GET /api/bookings`, frontend login/signup modal, and automated auth/role tests using zero external packages.
- **What came back:** `src/lib/auth.js`, `src/services/authService.js`, `users` table in SQLite/memory repositories, Bearer token middleware in `src/http/routes.js`, updated `public/index.html` and `public/app.js`, and `test/auth.test.js`.
- **What was wrong (or "nothing"):** A small syntax mismatch when adding `listMyBookings` to `bookingService.js` (function declaration style vs object method) and a plural filename typo (`authServices.js`).
- **What I changed:** Fixed the syntax in `bookingService.js`, renamed the service file to `authService.js`, and verified all 139 tests pass.


## Build 8 — Refunds, Waitlist, Expiry, and Test Suite
- Added time-based refund policy (`src/domain/refundPolicy.js`: 100% at 7+ days, 50% at 24h–7 days, 0% under 24h) and `refund()` support in `src/lib/mockPaymentGateway.js`.
- Added the `waitlist` table to `src/db/schema.sql` and waitlist/expiry repository methods to both `memory.js` and `sqlite.js`.
- Implemented refund processing, waitlist joining/offering/claiming, and stale pending-booking/offer expiry in `src/services/bookingService.js` and exposed them in `src/http/routes.js`.
- Added `test/build8.test.js` covering refund boundaries, waitlist handoff, and booking expiry (142/142 passing).
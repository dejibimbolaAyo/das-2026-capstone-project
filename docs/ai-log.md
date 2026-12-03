# AI log

Every time you give an AI tool a significant prompt, add an entry. Three lines each.
"Nothing was wrong" is allowed, but it is rarely true. Your instructor will read this.

## Build 1

### Prompt 1: Review and improve the ID/reference generator
- **What I asked:** Review the Build 1 implementation against `docs/build-1.md`, particularly the ID and booking-reference generator, and identify missing requirements.
- **What came back:** The review identified that the existing generator exported `referenceCode()` instead of the required `newReference()`. It proposed renaming the function, preserving backward compatibility, validating the requested reference length, and adding automated tests.
- **What was wrong (or "nothing"):** The original comment incorrectly suggested that `Math.random()` would be suitable for generating booking references. The implementation also lacked direct tests for UUID generation, custom reference lengths, and invalid inputs. I retained `referenceCode()` as an alias to avoid breaking existing imports and verified the changes with the full test suite.

## Build 2

### Prompt 1: Build 2 prompt (docs/build-2.md)
- **What I asked:** Implement the Build 2 requirements for event search, filtering, sorting, publishing and unpublishing, with automated tests covering the acceptance criteria.
- **What came back:** Event search and filtering by text, city, date and price; merge-sort ordering; publishing and unpublishing logic; and domain and API tests.
- **What was wrong (or "nothing"):** The initial date validation relied on JavaScript's Date parser, which can normalize impossible dates such as 2026-02-30 instead of rejecting them. I added explicit calendar-date validation and tests for impossible dates and invalid prices.

### Prompt 2: Review and correct Build 2 edge cases
- **What I asked:** Review the Build 2 implementation against its acceptance criteria, especially same-day date sorting, unpublishing, invalid dates and ensuring search operations do not mutate the original event list.
- **What came back:** Updated date sorting to use title order for events on the same calendar day, unpublishing support, and additional regression tests.
- **What was wrong (or "nothing"):** The initial date sort compared full timestamps, which could put two events on the same day in time order rather than title order as required. I corrected the comparator and updated the API and domain tests. I also added a test confirming filtering does not mutate the original summaries.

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


## Build 6

### Prompt 1: Implement the attendee frontend
- **What I asked:** Build the event browsing, filtering, event detail, ticket booking and mock payment experience using the approved React, Vite and Tailwind stack.
- **What came back:** A React frontend connected to the existing mock API, with sold-out states, checkout countdown and declined-payment retry.
- **What was wrong (or "nothing"):** The original course brief required plain HTML, CSS and JavaScript without a framework. React and Tailwind were used following the team's explicit decision. This deviation is documented in `docs/build-6.md`. The mock API remains the data boundary; payments are simulated.

### Prompt 2: Integrate the React production build
- **What I asked:** Serve the built React application through the Node HTTP server, support direct event routes and preserve 404 responses for missing assets and unknown API routes.
- **What came back:** SPA fallback support in `src/http/app.js`, production build configuration in `src/server.js`, and HTTP tests for these behaviours.
- **What was wrong (or "nothing"):** An initial test expected the title "Event Ticketing", but the actual document title was "Event Tickets". The assertion was corrected. The first server start also encountered `EADDRINUSE` because port 3000 was already occupied. This was a port conflict, not an application failure.

### Verification
- `npm test`: 233 passed, 0 failed.
- Production build completed successfully, with a non-fatal bundle-size warning.
- Production browser checks confirmed the homepage, event routes and booking/payment flow worked.

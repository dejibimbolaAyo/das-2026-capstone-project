# AI log

Every time you give an AI tool a significant prompt, add an entry. Three lines each.
"Nothing was wrong" is allowed, but it is rarely true. Your instructor will read this.

## Build 2

### Prompt 1: Build 2 prompt (docs/build-2.md)
- **What I asked:** The Build 2 prompt: search, filter and sort for events with my own stable merge sort, publishing rules, and the first `node:test` tests.
- **What came back:** `src/domain/eventSearch.js` and `src/domain/sorting.js`, publish/unpublish rules added to `src/domain/inventory.js`, and four test files (`eventSearch`, `inventory`, `queue`, `sorting`), with a `test` script in `package.json`.
- **What was wrong (or "nothing"):** Reviewed on 2026-12-09 with Claude, by reading the code and tests (not recorded at the time). Nothing wrong found. `mergeSort` is stable, copies its input and is checked against the built-in sort on random data (`test/sorting.test.js`). A date-only "to" filter includes the whole day. Drafts are hidden from the public list. Unknown sort keys and nonsense input are rejected. `npm test` passes.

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

### Prompt 1: frontend on mock data (docs/build-6.md)
- **What I asked:** The Build 6 prompt: a browser frontend on mock data. Browse and filter events, view one event, choose tickets, mock card checkout with a countdown.
- **What came back:** `public/index.html`, `public/event.html`, `public/css/styles.css`, and ES modules `public/js/api.js` (mock seam), `mockData.js`, `ui.js` and `pages/home.js`, `pages/event.js`.
- **What was wrong (or "nothing"):** Reviewed on 2026-12-09 with Claude, by reading the code and tests (not recorded at the time). Event text is put on the page with `textContent`, never `innerHTML`, so a title containing HTML cannot inject markup (`public/js/ui.js`). Filter inputs have `<label for>`, and the checkout area is `aria-live="polite"`. Nothing wrong found in those checks. I did not test it with a screen reader. The page was later replaced by the React app.

### Prompt 2: React event UI (commits ce50378, b28ad9d)
- **What I asked:** Move the event UI to React (`event-ui/`) with hooks for events, a single event and the countdown, and show the cause when events fail to load.
- **What came back:** A Vite React app with Home, EventPage, TicketForm and Checkout, and an `api.js` seam. A follow-up commit made the error message show the real cause.
- **What was wrong (or "nothing"):** The first version hid why events failed to load (fixed in `b28ad9d`), and a `package-lock.json` diff came along with it (trimmed).
- **Rules I was unsure about:** The course README says the frontend has "no framework", and commit `ce50378` moved it to React with Vite and MUI, which are outside packages. The backend still has none. I never wrote down why I moved to React, and I should have checked the rule before doing it. When I read the rules again I saw it broke "no framework", so in Build 11 I deleted `event-ui/` and rebuilt the pages in plain HTML, CSS and JavaScript.

## Build 7 (shipped on branch `build-9`, PR #38)

The branch is named `build-9`, but the content is course Build 7: login, roles and a connected app.

### Prompt 1: accounts, roles and a paginated list (backend)
- **What I asked:** The Build 7 prompt (docs/build-7.md): scrypt password hashing, HS256 tokens, signup/login/me routes, `requireUser` and `requireRole` guards, ownership checks, and tests. I also asked for `limit`/`offset` paging on `GET /api/events` and bulk seed data.
- **What came back:** `src/lib/password.js`, `src/lib/token.js`, `src/services/authService.js`, `src/http/guards.js`, `/api/auth/*`, `/api/my/events`, `GET /api/bookings`, `AUTH_SECRET` in `src/config.js`, `scripts/seed-bulk.js`, `test/auth.test.js`, and an updated OpenAPI file.
- **What was wrong (or "nothing"):** Reviewed on 2026-12-09 with Claude, by reading the code and tests (not recorded at the time). A missing, edited or expired token gives `UNAUTHENTICATED` (`test/auth.test.js`). The prompt says another person's booking should give `NOT_FOUND`, but the code and the S13 criteria give `FORBIDDEN`, so the code follows the criteria and the prompt and criteria disagree. `FORBIDDEN` tells a stranger that a reference exists; the risk is low because references are 8 random characters from a 32-letter alphabet. Signup accepts any of the three roles from anyone, as the prompt asks, although S01 says an attendee account is created; this is harmless for staff because they must also be assigned to an event (Build 9).
- **Rules I was unsure about:** Which error to give for another person's booking (see above). Known behaviour:

### Prompt 2: login, roles and paginator in the React UI
- **What I asked:** A login/signup page, session storage, role-aware navigation, My tickets, an organizer dashboard, a staff placeholder, and a home-page paginator.
- **What came back:** `AuthContext`, `RequireRole`, `session.js`, `Login`, `MyTickets`, `Organizer` and `Staff` pages, `useMyBookings`, and bearer-token handling in `api.js` that clears an expired session.
- **What was wrong (or "nothing"):** Reviewed on 2026-12-09 with Claude, by reading the code and tests (not recorded at the time). Nothing wrong found in the guard. `RequireRole` shows a "this page is for ... accounts" message for the wrong role. Hiding a page by role in React is only for convenience: the server enforces every role, and the auth tests call the API with the wrong role directly.

## Build 8 (on branch `build-10`, not yet merged)

The branch is named `build-10`, but the content is course Build 8: refunds, waitlist, expiry.

### Prompt 1: refunds, waitlist and expiry (docs/build-8.md)
- **What I asked:** A pure refund policy (7+ days 100%, 2+ days 50%, otherwise 0%) with an injectable clock, paid cancellation through the payment gateway, a first-in-first-out waitlist whose offers hold seats and expire, an expiry job for unpaid bookings, and the matching React screens.
- **What came back:** `src/domain/refundPolicy.js`, `src/lib/clock.js`, `seatService.js`, `waitlistService.js`, `src/jobs/maintenance.js`, compare-and-set status changes in `bookingService.js`, new repository methods, UI dialogs for cancel, waitlist join and offers, and new tests (268 in total).
- **What was wrong (or "nothing"):** Reviewed on 2026-12-09 with Claude, by reading the code and tests (not recorded at the time). The Build 5 gap is closed: `cancel` claims the booking with a compare-and-set before any money or seats move, and `test/refunds.test.js` fires three cancels at once and expects one refund and the seats freed once. Refund money is rounded down to whole cents. Boundaries are tested (exactly 7 days is 100%, exactly 2 days is 50%, one second before the start is 0%). Waitlist double-click and double-accept are tested the same way. Nothing wrong found.
- **Rules I was unsure about:** Refund boundaries: the code gives an exact boundary to the better tier (`src/domain/refundPolicy.js`). The offer time limit defaults to 15 minutes and the unpaid-booking hold to 10 minutes; both are set by environment variables in `src/config.js`.

## Build 9, course numbering (on branch `build-11`): QR check-in, CI, security

The branch is named `build-11` and also carries the unmerged `build-10` work (refunds and waitlist), which this build starts from.

### Prompt 1: QR check-in, CI and security (docs/build-9.md)
- **What I asked:** The Build 9 prompt: a signed ticket code with HMAC-SHA256 and a separate secret, a QR on the ticket page, a staff-only check-in with one atomic UPDATE, security headers, rate limiting, a GitHub Actions workflow, a security checklist, `.env.example`, and tests for a forged code, a duplicate, a cancelled booking, a wrong role and two simultaneous scans.
- **What came back:** `src/lib/ticketToken.js`, `src/lib/rateLimit.js`, `src/http/securityHeaders.js`, `src/services/checkinService.js`, `checkInBooking` in both repositories, routes for the ticket, staff assignment, staff events and `/api/checkin`, `.github/workflows/ci.yml`, `.env.example`, `docs/security-checklist.md`, a QR encoder and React screens, and `test/checkin.test.js` and `test/qr.test.js` (318 tests in total).
- **What was wrong (or "nothing"):**
  - The prompt says to use a vendored `public/js/qr.js`, but no such file exists in the repo and the project has no outside packages. A QR encoder had to be written (`event-ui/src/lib/qr.js`). I checked it with OpenCV's QR decoder on 29 strings from 1 to 213 bytes (versions 1 to 10) and on 960 renderings of ticket codes with every mask. No text failed on all masks, and 29 of 30 single misses decoded after changing the image scale or margin, so the misses come from the detector, not the encoder. One miss (a version 10 code of 213 bytes) was seen once and not seen again in a second run. I did not try a phone camera.
  - The spec asks for a Content-Security-Policy with no inline scripts, but `public/docs.html` had an inline script and a CDN script. I moved the script to `public/js/docs.js` and gave only the docs page a looser policy. The existing test that looked for the inline text had to change. I could not test the Scalar viewer under the new policy in a browser.
  - The spec says check-in is "for staff only", while the course README says staff scan "events they are assigned to". There was no assignment in the schema, so I added an `event_staff` table, an organizer endpoint to assign staff by email, and a staff-events list. That goes beyond the prompt.
  - I checked the simultaneous-scan test by removing the `AND status = 'paid'` guard: it failed in both repositories, and passed again with the guard back.
  - Rate-limit counters are in memory and the server does not read `X-Forwarded-For`; both are written in the security checklist as known limits.
  - When I wrote this I had only built the React app and tried the same steps with `curl`. That app is gone now. In Build 11 I went through the same path in Chrome on the plain pages (attendee login, My tickets, Show QR code, then staff Check-in) and it worked. The QR came out 300px wide on a phone-sized window with the cancel button under it. I ran Chrome through a script, so I did not tap it with my own fingers.
- **Rules I was unsure about:** whether a random ticket secret per start is acceptable when `TICKET_SECRET` is unset (the prompt says "no default value"); I chose a random one with a console warning, so QR codes stop working after a restart. Camera scanning is not built: staff paste the code text.

### Prompt 2: the browser pages, in plain HTML, CSS and JavaScript
- **What I asked:** Build the pages in `public/` with no framework, following the course rules, using the real API: login, my tickets with the QR code, organizer, staff check-in, and the existing home and event pages.
- **What came back:** `public/login.html`, `tickets.html`, `organizer.html`, `checkin.html` with page scripts in `public/js/pages/`, shared `session.js`, `nav.js`, `qrSvg.js`, a `fetch`-based `api.js` that replaces the mock (and `mockData.js` is removed), the QR encoder as `public/js/qr.js`, a paginated home page, waitlist and "resume payment" on the event page, and `test/pages.test.js`.
- **What was wrong (or "nothing"):**
  - Earlier in this build I had added React screens in `event-ui/`, which goes against the course's "no framework" rule. They are replaced by these pages. The React app from before this build was deleted afterwards (`event-ui/` is gone), at my request.
  - The home page filtered cities with a drop-down built from the first page of events, which stops working once events are paged; it is now a text box.
  - The first browser run found only test problems, not page bugs: my script read a message before the page had finished loading, and a favicon request returned 404 (fixed with an empty icon link).
  - Checked in real Chrome with 27 scripted steps: paging, filters, redirect to login and back, signup, booking and paying, the QR drawn, the refund preview, wrong-role pages, organizer create/tier/staff/publish, and staff admit, duplicate, edited and wrong-event scans. No console errors and no CSP violations.
  - Not checked: a phone camera scanning the QR from the screen, screen readers, and small screens beyond the default layout.
  - I also went through every page in Chrome at phone width (390px) and desktop width, using a script that fills in the real forms and presses the real buttons. I opened the screenshots and looked at them myself: home, event, My tickets with the QR, login, check-in and the organizer page. No console errors and nothing scrolled sideways. The attendee pages looked fine. I have not tried a real phone or scanned the QR with a real camera.

### Prompt 3: restyle the pages to the Gatepass design
- **What I asked:** Look at the design canvas, then restyle the existing plain-HTML pages to match it, keeping the behaviour and the strict Content-Security-Policy.
- **What came back:** A new `public/css/styles.css` using the design's colours, fonts and components, self-hosted fonts in `public/fonts/` with `public/css/fonts.css`, a header and footer built by `nav.js` (brand mark, active link, user chip), a hero with filters and tinted date cards on the home page, a two-column event page with a "Choose tickets" panel, log-in and sign-up tabs with role cards, and styled tickets, organizer and check-in pages.
- **What was wrong (or "nothing"):**
  - The design uses inline `style="..."` everywhere and loads fonts from Google, and both are blocked by our Content-Security-Policy. All styles moved into the stylesheet, and the fonts were downloaded and self-hosted. They are variable fonts, so my first download saved the same file several times; I kept one per family and subset (4 files).
  - The design has event photos, categories, descriptions, organizer names, a multi-tier cart, configurable refund rules, organizer dashboard statistics and a "pass on this offer" action that our backend does not have. I did not build those: the cards use a coloured date block instead of a photo, and the event page shows only facts we have. They need backend work and are listed as gaps.
  - The e2e run in Chrome (28 steps) passes with no console errors or CSP violations. The check-in page is not a phone camera screen as in the design: staff still paste the code.
  - At 390px I looked at home, event, login, My tickets and check-in and they looked right. One small thing: on check-in the chosen event in the dropdown gets cut off at the end ("18:0") because the text is longer than the box. I left it because it still works and the full text shows when you open the list.


### Prompt 4: organizer bookings and event editing
- **What I asked:** The course README says an organizer can create, **edit** and publish events and tiers, and can **see bookings for their own events only**. We had neither. Build both in the API and the plain-JavaScript organizer page, with tests, following the course rules.
- **What came back:** `PATCH /api/events/:id`, `PATCH /api/events/:id/tiers/:tierId` and `GET /api/events/:id/bookings` (paged, with attendee names and a money summary in whole cents); `updateTierDetails` and `listBookingsForEvent` in both repositories; `updateEvent`, `updateTier` and `listEventBookings` in `eventService`; the error code `TIER_BELOW_SOLD` (409); OpenAPI entries and a regenerated `docs/openapi.json`; edit forms and a Bookings table on `/organizer`; and `test/organizer.test.js` (runs on both repositories, 375 tests in total pass).
- **What was wrong (or "nothing"):**
  - The existing `updateTier` writes `sold` too. Using it for edits would overwrite the seat count with a stale value if a booking landed in between, which is the overselling bug from Build 5 again. I did not use it. A new `updateTierDetails` never touches `sold`, and the "capacity not below sold" rule is inside the SQL statement (`AND sold <= ?`), not only in the service.
  - Raising a tier's capacity must give the new seats to the people waiting. `eventService` had no link to `seatService`, so I passed it in (`server.js` and the test helper changed). Without that, seats would sit free while the waitlist waited.
  - The booking list hides `id`, `userId` and `chargeId`, and shows attendee names only (no email), because the organizer needs to see who is coming but not more.
  - Status is not editable through the event PATCH, so publishing still goes through the publish route that checks for tiers. A test sends `status: "draft"` and checks it is ignored.
  - A price change applies to new bookings only; a booking keeps its own `amountCents` (tested).
  - The Chrome e2e script I use broke at first: it picked "the first text input" in the event card, which is now the edit form. I scoped it to the add-tier form. After that, 32 steps pass, including editing a tier and an event, a prefilled date, and the empty Bookings panel.
  - I checked this one in the browser too. I made 24 paid bookings, logged in as the organizer and opened Bookings. It showed 20 rows and "48 tickets sold · ₦178,500 · 0 checked in". There were names but no emails. "Show more" added the last 4 rows and then went away. My script tried a 25th booking and it was refused, because the VIP tier only had 10 seats. That was my test data, not a bug. Looking at the phone-sized screenshot I found a real problem: the Amount and Status columns were off the right edge and you had to swipe sideways to see them. I made the table text and padding smaller on small screens and now all the columns fit at 390px. A narrower phone might still need a swipe.
- **Rules I was unsure about:** whether an organizer may see an attendee's email. The README only says "see bookings for their own events only", so I chose the smaller set (name, reference, tier, quantity, amount, status).

### Prompt 5: fixes from an outside test report
- **What I asked:** I pasted a black-box test report of the running app and asked Claude to check each finding against the code and then fix items 1 to 4: started events could be booked, events could be created in the past, the cancel message for free tickets gave the wrong reason, and titles had no length limit.
- **What came back:**
  - A shared rule in `src/domain/validation.js` for "start date must be in the future" and "has the event started", plus length limits (title 120, city 80, venue 120, tier name 60).
  - The event service now takes a clock. It rejects past dates on create and on a changed date, and leaves started events out of the public search.
  - Booking and joining the waitlist return `409 EVENT_STARTED` after the start time.
  - On the pages: an "Ended" badge with no Book buttons, `maxlength` on the organizer inputs, and a separate cancel message for free tickets.
  - 14 new tests in `test/eventTiming.test.js`, run on both repositories, and the OpenAPI file was regenerated.
- **What was wrong (or "nothing"):**
  - The first test run failed 10 tests. Several tests used the fixed date 5 Dec 2026 and the real clock is now past that, so "must be in the future" rejected them. One API test built its own server without the fake clock. I moved those dates to 2030 and passed the clock in. The code was fine.
  - I checked that the new test really catches the bug: I took out the started check in `book` and the test failed, then I put it back.
  - I did not fix everything in the report. Login throttling already exists (30 tries a minute per IP; the tester only tried 25) and "no lockout per account" is written in the security checklist as a known limit. The check-in 429 was seen on a server that had been running since before my latest changes, so I want to retest it on a fresh one. Accepting a waitlist offer for a started event is not blocked; the offer window is short, so I left it.
  - Checked in Chrome (script-driven) at 390px: the ended event page, the free-ticket cancel message, the maxlength on the form, and the 409 from the API. All passed and I looked at the screenshot of the ended page.
- **Rules I was unsure about:** the course docs do not say whether past events must be refused, so this is my own business rule. It uses plain functions in `src/domain/`, with no I/O.

### Prompt 6: the small items from the test report rerun
- **What I asked:** I pasted a second test report and asked Claude to do items 4 to 9: keep the search in the URL, show the year on cards from another year, refresh the seat count after booking, drop the stray comma when an event has no venue, show the check-in "already scanned" time in local time, and add `Retry-After` to a 429.
- **What came back:** changes in `home.js`, `event.js`, `tickets.js`, `checkin.js`, `rateLimit.js` and `app.js`, two new test assertions for `Retry-After`, a README line, and a Chrome run with 12 checks for items 4 to 8.
- **What was wrong (or "nothing"):**
  - The second report said items 1 to 3 were still open. They were not: the server on port 3000 had been started before those fixes were committed, and Node does not reload server code. The pages looked fixed only because they are plain files read on every request. A fresh server passed. I restarted nothing myself; restart is the fix.
  - The report also said the login limit was "fixed", but nothing changed there. The tester had simply sent more than the 30 tries a minute that were always allowed.
  - For the URL filters I had to guard against junk like `?sort=bogus&page=zzz`; without the guard the sort box can end up empty. The Chrome run checks that case.
  - For the seat count I refresh the tier list from the server after booking instead of subtracting in the browser, so the number is always the server's.
- **Rules I was unsure about:** nothing new. The server still sends the ISO time in the message; only the page turns it into local time, so the API output did not change.
  - When I restarted the server and re-seeded, the seed script failed: it used fixed dates in early December 2026, which my new "must be in the future" rule refuses. The 2,000 generated filler events also started on 1 Dec 2026, so 23 of them were already in the past. That is where part of the tester's "23 started events" came from. Both now count from today, and a check of the new database shows 0 events in the past.


### Prompt 7: redesign the event page

- **What I asked:** I sent a screenshot of the event page and asked for a more professional design, as a senior designer would do it.
- **What came back:** a new `public/js/pages/event.js` layout and CSS in `styles.css`: an indigo hero band with a date tile, an "Event details" block, the refund policy as three steps (100%, 50%, none), and a ticket panel that stays in view while scrolling, with a + / − quantity picker and a running total.
- **What was wrong or needed a check:** the first version said "Doors and scanning from 13:00". Nothing in our data says when doors open, so it was invented; it now says "Starts at 13:00". Nothing changed on the server, only the page, and it is still plain JS and CSS with no inline styles. I ran the Chrome script (32 checks, including booking and paying on this page) and the 391 tests, and all passed. I only looked at the logged-out view in a screenshot, so I still need to look at the logged-in quantity picker myself.

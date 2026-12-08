# AI log

Every time you give an AI tool a significant prompt, add an entry. Three lines each.
"Nothing was wrong" is allowed, but it is rarely true. Your instructor will read this.
## Build 1

### Prompt 1: Setup - clone, demo, benchmark
- **What I asked:** I asked how to run the Build 1 demo and benchmark and understand the results.
- **What came back:** The AI showed me the commands and how to double BOOKINGS from 100,000 to 200,000.
- **What was wrong (or "nothing"):** npm run demo failed in my VS Code terminal because PowerShell blocked npm.ps1. I used npm.cmd for both commands. The demo refused a booking when there weren’t enough seats and named Chidi next after Ada cancelled. When I doubled BOOKINGS, Array.find went from 989.79 ms to 1,945.68 ms, and Map.get stayed about the same at 0.60 ms and 0.59 ms.s



## Build 2

### Prompt 1: Build 2 prompt (docs/build-2.md)
- **What I asked:** I asked AI to finish the missing Build 2 features and tests, including unpublishing events.
- **What came back:** AI added unpublishing, improved date validation, and added tests.
- **What was wrong (or "nothing"):** .The first test run had four failures because the date sort ignored event start times. I asked AI to sort by the full start time and use the title when start times match. I ran the tests again, and they passed.

### Prompt 2:Fix event sorting
- **What I asked:** I asked AI to sort events by their full start time, earliest first, and use the title when start times match.
- **What came back:** AI fixed the date sorting. I ran `npm.cmd test` again, and the tests passed.
- **What was wrong (or "nothing"):** Nothing showed up in the second test run.

## Build 3

### Prompt 1: Build 3 prompt (docs/build-3.md)
- **What I asked:** I asked AI to check my project against the Build 3 checklist
- **What came back:**AI found the architecture diagrams, booking status tests, and /health route already in the project.
- **What was wrong (or "nothing"):** AI made no changes. I started the server and saw {"status":"ok"} in my browser. The tests showed ___ failures.

## Build 4

### Prompt 1: Build 4 prompt (docs/build-4.md)
- **What I asked:** I asked AI to check the Build 4 API and update the examples for Windows PowerShell.
- **What came back:** AI updated the guide to use curl.exe and login tokens.
- **What was wrong (or "nothing"):** he guide initially used the attendee token for organizer commands. That was corrected. I created and published an event, found it in public search, paid for a booking, and cancelled a separate unpaid booking. A second payment attempt returned 409 INVALID_TRANSITION. After cancellation, the event showed 99 seats left.
- **Rules I was unsure about:**I was unsure which sign-in method the API examples should use because the guide showed x-user-id. I checked the app and used Bearer tokens with the correct role. I also adjusted how the commands send JSON so they work in PowerShell.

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


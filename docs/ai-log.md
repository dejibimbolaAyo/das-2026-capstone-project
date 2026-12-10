# AI log

Every time you give an AI tool a significant prompt, add an entry. Three lines each.
"Nothing was wrong" is allowed, but it is rarely true. Your instructor will read this.

## Build 2

### Prompt 1: Build 2 prompt (docs/build-2.md)
- **What I asked:** Implement Build 2 sorting, event publishing/search, and acceptance-criteria tests.
- **What came back:** Added a stable merge sort, event publication and summary helpers, pure search/filter/sort functions, a Node test suite, and the `npm test` script. I also filled in the three S04 acceptance criteria.
- **What was wrong (or "nothing"):** During review, I found and corrected escaped newline/regular-expression mistakes and tightened validation for impossible ISO calendar dates. The test suite still needs to be run with Node 22.13+ before this build can be considered verified.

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

### Prompt 1: REST API implementation
- **What I asked:** Implement the in-memory REST API for event creation, ticket tiers, publishing, event search, bookings, payments, and cancellations.
- **What came back:** Added API routes, service functions, repository support, mock payment processing, and protected routes using the `x-user-id` header.
- **What was wrong (or "nothing"):** Some tests initially failed because of differences in expected error responses and payment handling. I reviewed the failing tests and corrected the implementation.

### Prompt 2: API testing
- **What I asked:** Test the API endpoints and confirm that booking, payment, cancellation, and authorization work correctly.
- **What came back:** Added API tests covering successful requests, invalid requests, payment failures, and booking restrictions.
- **What was wrong (or "nothing"):** Some edge cases needed additional testing, especially preventing a cancelled or already-paid booking from being paid for again.

## Build 5

### Prompt 1: SQLite persistence
- **What I asked:** Add SQLite database persistence so events, ticket inventory, bookings, and payment updates would be stored instead of existing only in memory.
- **What came back:** Added the SQLite database setup, repository implementation, database queries, and persistence for event and booking operations.
- **What was wrong (or "nothing"):** Some database operations needed careful handling to ensure ticket inventory and booking changes remained consistent.

### Prompt 2: Repository and persistence testing
- **What I asked:** Review the SQLite repository and test event creation, booking, payment, cancellation, and inventory updates.
- **What came back:** Added tests for SQLite data retrieval, booking creation, payment updates, cancellation, and transaction rollback.
- **What was wrong (or "nothing"):** I checked that failed booking operations did not leave ticket inventory incorrectly updated and that cancellation did not release seats twice.

## Build 6

### Prompt 1: Frontend implementation
- **What I asked:** Build the frontend for browsing events, filtering and sorting, viewing event details, booking tickets, and making mock payments.
- **What came back:** Added the HTML pages, CSS styling, JavaScript modules, mock event data, event filtering, ticket booking, checkout countdown, and mock payment functionality.
- **What was wrong (or "nothing"):** Some functions and formatting logic were duplicated between files. I reviewed the imports and moved shared price formatting into the UI helper file.

### Prompt 2: Frontend API testing
- **What I asked:** Create tests for the frontend API to check event listing, searching, filtering, booking, and payment validation.
- **What came back:** Added `frontendApi.test.js` with tests covering the main frontend API functions and payment scenarios.
- **What was wrong (or "nothing"):** I ran the frontend API tests alongside the existing project tests. The full test run completed with 106 passing tests and zero failures.

## Build 7: Login, roles and a connected application

**What I asked:**  
Implement user registration and login, password hashing, authentication tokens, role-based access control for attendees, organizers and staff, and connect the frontend to the real API.

**What came back:**  
The implementation added password hashing, token authentication, authentication routes, role guards, protected API endpoints, and frontend pages for login, attendee tickets and event organizers.

**What was wrong or needed improvement:**  
The implementation needed careful review to ensure passwords were never stored or returned in plain text, users could only access their own bookings, organizers could only manage their own events, and protected routes checked permissions on the server.

**What I changed:**  
Reviewed the authentication and authorization logic, connected the frontend to the API, and tested registration, login, protected routes, and role-based access.

**Verification:**  
Ran the automated tests for authentication, authorization, booking ownership and frontend API requests.

## Build 8: Refunds, waitlist and booking expiry

**What I asked:**  
Implement the refund policy, booking cancellation and refunds, waitlist offers with an expiry time, and automatic expiry of unpaid bookings.

**What came back:**  
The implementation added refund handling, waitlist management, booking expiry, a controllable clock, and maintenance-job logic.

**What was wrong or needed improvement:**  
The implementation needed careful review to ensure seats were released only once, paid bookings were not expired, and waitlist offers followed the correct order and time limit.

**What I changed:**  
Reviewed the booking and expiry logic and ran the automated tests for cancellation, refunds, waitlist behaviour, and expiry edge cases.

## Build 9: QR check-in, CI and security

**What I asked:**  
Implement signed QR ticket tokens, staff-only check-in, rejection of forged and repeated scans, security headers, rate limiting, environment-based secrets, and GitHub Actions CI.

**What came back:**  
The implementation added ticket-token signing and verification, QR generation, a staff check-in page and API, security headers, rate limiting, and automated tests.

**What was wrong or needed improvement:**  
The initial check-in flow did not verify that a ticket belonged to the event being checked. The check-in request also needed to send the event ID.

**What I changed:**  
Added event ID validation to the check-in service and API request. Added tests for valid tickets, wrong events, forged tokens, unauthorized roles, cancelled or refunded tickets, and simultaneous scans. Confirmed that the SQLite conditional update allows only one successful check-in.

**Verification:**  
`npm test` completed successfully with 111 tests passed and 0 failures.
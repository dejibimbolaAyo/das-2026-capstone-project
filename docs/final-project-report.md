# Final Project Report

## Event Ticketing and Booking Platform

**Course:** Software Development (Frontend and Backend)  
**Cohort:** 1  
**Group:** 54  
**Submission date:** 7 December 2026  
**Repository:** https://github.com/otechhub7-ctrl/das-2026-capstone-project

## 1. Project overview

The project is a full-stack event ticketing and booking platform. Organizers can create and publish events and ticket tiers; attendees can discover events, reserve and pay for tickets using a simulated payment gateway, cancel bookings under a defined refund policy, and join waitlists; assigned staff can check attendees in using QR tickets.

The system focuses on three important booking challenges: preventing overselling when many people compete for the last seats, applying consistent refunds, and offering released seats fairly through a timed first-in-first-out waitlist.

## 2. Objectives

- Build a working frontend connected to a JavaScript REST API.
- Support Organizer, Attendee and Staff roles with role-based access.
- Store application data persistently in SQLite.
- Prevent ticket inventory from exceeding event-tier capacity.
- Support mock payments, cancellations and policy-based refunds.
- Provide FIFO waitlists with expiring seat offers.
- Generate and validate QR tickets and prevent repeated check-ins.
- Add automated tests, continuous integration and basic security controls.

## 3. System design and technologies

- **Frontend:** React, JavaScript, HTML and CSS (in `event-ui/`).
- **Backend:** Node.js 22.13+ and a JavaScript REST API.
- **Database:** SQLite, accessed through repository modules.
- **Testing:** Node.js built-in test runner (`node:test`).
- **API documentation:** OpenAPI, available from the running application at `/docs`.
- **Payments:** Mock payment gateway only; no real payment is processed.
- **Automation:** GitHub Actions CI workflow.

The code is organized into domain rules, services, repositories, HTTP routing, shared libraries, scripts, tests and documentation. The memory repository supports fast tests, while SQLite provides persistent application storage.

## 4. Main functionality delivered

### Event and ticket management
Organizers can manage events and ticket tiers. Public event discovery supports searching, filtering and sorting.

### Booking and inventory protection
Attendees can reserve tickets and complete simulated payments. SQLite inventory reservation uses an atomic conditional update so concurrent requests cannot sell more tickets than the available capacity.

### Authentication and authorization
The application supports account authentication and the Organizer, Attendee and Staff roles. Access to private booking and event operations is restricted by role and ownership.

### Refunds and cancellations
The refund policy is based on time remaining before an event:
- 7 days or more: 100% refund.
- 2 days up to less than 7 days: 50% refund.
- Less than 2 days: 0% refund.
- An event that has started cannot be cancelled under this policy.

Refund calculations use integer minor currency units. Cancellation uses guarded state updates so inventory is not released twice.

### Booking expiry and waitlists
Unpaid booking holds expire after 10 minutes. Waitlist offers reserve released seats for 15 minutes. Waitlist entries are processed FIFO; an expired offer passes to the next eligible attendee.

### QR check-in and security
Tickets use signed QR data for validation. Staff check-in is restricted to assigned events, and repeated scans are rejected. The server includes security controls such as security headers and rate limiting.

## 5. Testing and quality assurance

The project uses automated unit, integration and API tests. Coverage includes domain rules, API behavior, SQLite repository behavior, booking capacity and overselling, refunds, waitlist ordering, timed expiry, QR validation and check-in.

**Recorded CI evidence:** GitHub Actions run **47786376454** completed successfully for the Build 8 implementation before the final documentation-only submission files were added. That run passed **213 tests with 0 failures**, installed the frontend dependencies with `npm ci`, and completed the frontend production build. Check the pull request's latest Checks tab for a fresh run covering the final documentation commits.

The evidence document in `docs/test-evidence.md` explains how to open the run and capture screenshots for the submission folder.

## 6. How to run the project

Requirements: Node.js 22.13 or newer and npm.

From the repository root:

```bash
npm test
npm start
```

The API documentation is available at `http://localhost:3000/docs` while the server is running.

To install and build the frontend:

```bash
cd event-ui
npm ci
npm run build
```

Other useful root scripts include `npm run demo`, `npm run benchmark`, `npm run seed` and `npm run oversell`.

## 7. Limitations and scope

- Payments are simulated; the platform does not process real money.
- The application is a course capstone and is not presented as a production payment or ticketing service.
- A pull request containing the final Build 8 updates is awaiting merge into the official course repository. The fork and pull-request links are included in the submission checklist; the PR should not be described as merged until GitHub confirms it.

## 8. Conclusion

The project brings together frontend development, API design, persistence, authentication, concurrency-safe inventory management, automated testing and CI. It demonstrates how explicit business rules and automated tests can protect important ticketing workflows such as booking capacity, refunds, waitlists and check-in.

## 9. Project links

- Student repository: https://github.com/otechhub7-ctrl/das-2026-capstone-project
- Build 8 pull request: https://github.com/dejibimbolaAyo/das-2026-capstone-project/pull/58
- Official course repository: https://github.com/dejibimbolaAyo/das-2026-capstone-project

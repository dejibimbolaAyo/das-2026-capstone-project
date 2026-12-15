# Security Checklist

This document records the security controls implemented in the Event Ticketing
and Booking Platform and identifies items that must be checked before deployment.

## 1. Authentication and account security

- [x] Passwords are hashed using Node.js scrypt rather than stored as plain text.
- [x] Login tokens are signed using HMAC-SHA256.
- [x] Login tokens are verified before protected operations are allowed.
- [x] Public signup creates attendee accounts only.
- [x] Public signup cannot assign organizer or staff privileges.
- [x] Server-side role checks protect organizer and staff operations.
- [x] Provide dedicated scripts for creating organizer and staff accounts using environment variables.
- [x] Hash privileged account passwords and reject duplicate email addresses during account creation.
- [x] Establish a secure local process for listing, activating, and deactivating organizer and staff accounts; document trusted-operator access and session limitations.

## 2. Ticket token security

- [x] Ticket tokens are signed using HMAC-SHA256.
- [x] Ticket tokens use a separate secret from login tokens.
- [x] Ticket signatures are compared using a constant-time comparison.
- [x] Ticket payloads contain only the booking reference and issue time.
- [x] Edited, forged, malformed, and incorrectly signed tokens are rejected.
- [x] Ticket tokens are issued for paid bookings.
- [x] Personal information such as attendee names and email addresses is excluded
      from the ticket token.

## 3. Check-in protection

- [x] Only authenticated staff can access the check-in API.
- [x] Attendees are rejected with FORBIDDEN when attempting check-in.
- [x] Tickets presented for the wrong event are rejected.
- [x] Forged ticket tokens are rejected.
- [x] Refunded bookings cannot be checked in.
- [x] A ticket can only be checked in once.
- [x] The first check-in time is retained and returned for duplicate attempts.
- [x] SQLite uses a conditional UPDATE to make the check-in transition atomic.
- [x] Tests verify that simultaneous scans admit only one request.
- [x] Complete and manually verify the staff check-in browser interface.

## 4. HTTP security

- [x] Content-Security-Policy is applied to HTTP responses.
- [x] The script policy does not allow inline scripts.
- [x] X-Content-Type-Options is set to nosniff.
- [x] Referrer-Policy is set to strict-origin-when-cross-origin.
- [x] X-Frame-Options is set to DENY.
- [x] Login requests have a per-IP rate limit.
- [x] Check-in requests have a separate per-IP rate limit.
- [x] Rate-limited requests receive HTTP 429.
- [x] Use shared SQLite rate-limit storage across multiple server instances sharing the same database file; use a dedicated shared store for multi-host deployments.
- [x] Test shared login and check-in rate limits across separate HTTP server instances.
- [x] Apply a documentation-specific CSP to `/docs` and `/docs.html` to support Scalar's inline styles and jsDelivr connections; automated tests verify both paths.
- [x] Manually verify the Scalar documentation page in the browser under the documentation-specific CSP.

## 5. Secrets and configuration

- [x] AUTH_SECRET and TICKET_SECRET are separate configuration values.
- [x] The production server requires both AUTH_SECRET and TICKET_SECRET.
- [x] The production server validates that TICKET_SECRET is at least 32 characters.
- [x] .env.example documents the required configuration without real secrets.
- [x] Validate that AUTH_SECRET is at least 16 characters.
- [x] Validate that TICKET_SECRET is at least 32 characters.
- [x] Reject identical AUTH_SECRET and TICKET_SECRET values.
- [x] Require both secrets before production server startup.
- [ ] Set strong, unique secrets in the deployment environment.
- [x] Add Git ignore rules for environment files, databases, private keys, and certificate bundles.
- [x] Verify that no real environment files, databases, or private-key files are tracked by Git.
- [x] Keep .env.example tracked as a placeholder-only configuration template.
- [ ] Never commit real secrets or production credentials.
- [ ] Confirm that environment variables are loaded by the deployment process.

## 6. Testing

- [x] Authentication and role-protection tests pass.
- [x] Forged ticket-token tests pass.
- [x] Duplicate check-in tests pass.
- [x] Simultaneous check-in tests pass.
- [x] Rate-limiting tests pass.
- [x] Security-header tests pass.
- [x] Memory and SQLite repository tests pass.
- [x] Mock payment charges and refunds persist across server restarts.
- [x] Production secret validation tests pass.

## 7. Final deployment checks

Before deploying:

- [x] Run npm test and confirm that all tests pass (274 passed, 0 failed).
- [ ] Configure production secrets outside the source code.
- [ ] Verify that the database is stored securely and backed up.
- [ ] Use HTTPS in production.
- [x] Review the Content-Security-Policy against actual browser behavior.
- [x] Complete and test the QR ticket display and staff check-in interface.
- [ ] Review logs to ensure passwords, secrets, and ticket tokens are not exposed.


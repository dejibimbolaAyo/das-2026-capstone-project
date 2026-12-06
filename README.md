# Event Ticketing & Booking Platform (Group 146 Capstone)

A full-stack event ticketing, booking, and waitlist platform built with **zero external dependencies** using native Node.js (`node:http`, `node:sqlite`, `node:crypto`, and `node:test`).

---

## Key Features

- **Event & Tier Management:** Organizers can create draft events, define multiple ticket tiers with pricing and capacity limits, and publish events to the public catalog.
- **Atomic Overselling Protection:** Seat reservations and releases are enforced atomically in both the in-memory and SQLite repositories so concurrent bookings cannot oversell a tier.
- **Authentication & Role-Based Access:** Native `scrypt` password hashing, `HMAC-SHA256` signed Bearer tokens, and role enforcement (`attendee`, `organizer`, `staff`).
- **Booking & Payment Lifecycle:** Full state-machine transitions (`pending` → `paid`, `pending` → `cancelled`, `paid` → `refunded`, `pending` → `expired`) backed by a mock payment gateway.
- **Time-Based Refund Policy:** Automated refund calculation based on time remaining before the event:
  - **7+ days before event:** 100% refund
  - **24 hours to 7 days before event:** 50% refund
  - **Under 24 hours before event:** 0% refund
- **Waitlist & Automatic Offers:** When a booking is cancelled or refunded, released seats are automatically offered to the next waiting user with a 15-minute claim window.
- **Stale Expiry:** Expired pending bookings and unclaimed waitlist offers are swept and their seats returned to inventory.
- **Production Hardening:** `GET /api/health` readiness endpoint, HTTP security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`), and graceful `SIGINT`/`SIGTERM` shutdown.

---

## Architecture Overview


```text
src/
├── domain/          # Pure business rules, state transitions, refund policy, errors
├── db/              # SQLite schema (schema.sql) and database initialization
├── repositories/    # Swappable storage adapters (memory.js & sqlite.js)
├── services/        # Application use cases (auth, events, bookings, waitlist, expiry)
├── http/            # Zero-dependency HTTP router, middleware, security headers, routes
├── lib/             # Crypto utilities and mock payment gateway
├── compose.js       # Dependency wiring
└── server.js        # Entry point and graceful shutdown
public/              # Frontend UI (events catalog, auth modal, booking & My Tickets)
test/                # 144 automated unit and integration tests (node:test)
docs/                # AI usage log and architecture notes


```

## How to Run

### Prerequisites
- **Node.js 22.5+** (required for built-in `node:sqlite`)
- No `npm install` needed — this project has **zero external dependencies**.

### 1. Clone the repository
```bash
git clone <your-repo-url>
cd das-2026-capstone-project

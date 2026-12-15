
# System Architecture

## 1. Layered Architecture

The application is organised into four layers.

```mermaid
flowchart TD
    A[Routes / HTTP] --> B[Services]
    B --> C[Business Rules / Domain]
    B --> D[Repositories / Data]
    C --> D
```

- **Routes / HTTP:** Receives HTTP requests and sends responses. It must not contain business rules or directly manage database operations.
- **Services:** Coordinates application operations. It must not handle HTTP request details.
- **Business Rules / Domain:** Contains booking rules, validation and state transitions. It must not depend on HTTP routes.
- **Repositories / Data:** Stores and retrieves application data. It must not decide business rules.

## 2. Data Model

```mermaid
erDiagram
    USERS ||--o{ BOOKINGS : makes
    EVENTS ||--o{ TICKET_TIERS : contains
    EVENTS ||--o{ BOOKINGS : receives
    TICKET_TIERS ||--o{ BOOKINGS : selected_for

    USERS {
        string id
        string name
        string email
    }

    EVENTS {
        string id
        string title
        string status
    }

    TICKET_TIERS {
        string id
        string event_id
        string name
        number price
        number quantity
    }

    BOOKINGS {
        string id
        string user_id
        string event_id
        string tier_id
        string status
    }
```

A user can make multiple bookings. An event can contain multiple ticket tiers and receive multiple bookings. Each booking belongs to a user, event and ticket tier.

## 3. Booking Life Cycle

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> paid
    pending --> cancelled
    paid --> checked_in
    paid --> refunded
    paid --> cancelled
    cancelled --> [*]
    refunded --> [*]
    checked_in --> [*]
```

The booking starts as pending. A successful payment changes it to paid. A pending booking can also be cancelled. A paid booking can be checked in, refunded or cancelled.

Cancelled, refunded and checked_in are final states. No further transitions are allowed from these states.

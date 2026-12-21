
-- Build 5: Database schema.
-- Run by src/db/connection.js whenever it opens a database.
-- Every statement uses IF NOT EXISTS, so rerunning this schema does not
-- overwrite existing data.
--
-- Database constraints protect against invalid bookings and overselling,
-- even if application-level JavaScript contains a bug.

-- Build 9: Users sign up with an email and password.
-- Passwords are stored only as scrypt hashes, never as plain text.
-- connection.js adds password_hash to databases created before Build 9.
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  name          TEXT,
  email         TEXT UNIQUE,
  role          TEXT CHECK (role IN ('organizer', 'attendee', 'staff')),
  password_hash TEXT,
  is_active     INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS events (
  id            TEXT PRIMARY KEY,
  organizer_id  TEXT NOT NULL REFERENCES users (id),
  title         TEXT NOT NULL CHECK (length(trim(title)) > 0),
  city          TEXT NOT NULL CHECK (length(trim(city)) > 0),
  venue         TEXT NOT NULL DEFAULT '',
  starts_at     TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'draft'
                CHECK (status IN ('draft', 'published'))
);

CREATE TABLE IF NOT EXISTS ticket_tiers (
  id           TEXT PRIMARY KEY,
  event_id     TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  name         TEXT NOT NULL CHECK (length(trim(name)) > 0),
  -- Money is always stored as whole cents.
  price_cents  INTEGER NOT NULL
               CHECK (typeof(price_cents) = 'integer' AND price_cents >= 0),
  capacity     INTEGER NOT NULL
               CHECK (typeof(capacity) = 'integer' AND capacity >= 1),
  sold         INTEGER NOT NULL DEFAULT 0
               CHECK (typeof(sold) = 'integer'),
  -- Final database-level protection against overselling.
  CHECK (sold >= 0 AND sold <= capacity)
);

CREATE TABLE IF NOT EXISTS bookings (
  id            TEXT PRIMARY KEY,
  reference     TEXT NOT NULL UNIQUE,
  user_id       TEXT NOT NULL REFERENCES users (id),
  event_id      TEXT NOT NULL REFERENCES events (id),
  tier_id       TEXT NOT NULL REFERENCES ticket_tiers (id),
  quantity      INTEGER NOT NULL
                CHECK (typeof(quantity) = 'integer' AND quantity BETWEEN 1 AND 10),
  amount_cents  INTEGER NOT NULL
                CHECK (typeof(amount_cents) = 'integer' AND amount_cents >= 0),
  status        TEXT NOT NULL
                CHECK (
                  status IN (
                    'pending',
                    'paid',
                    'cancelled',
                    'expired',
                    'refunded',
                    'checked_in'
                  )
                ),
  charge_id     TEXT,
  created_at    TEXT NOT NULL,
  paid_at       TEXT,
  cancelled_at  TEXT,
  refund_cents  INTEGER
                CHECK (
                  refund_cents IS NULL OR
                  (
                    typeof(refund_cents) = 'integer'
                    AND refund_cents >= 0
                  )
                ),
  refund_id     TEXT,
  refunded_at   TEXT,
  checked_in_at TEXT
);

-- Build 8: Attendees waiting for sold-out ticket tiers.
CREATE TABLE IF NOT EXISTS waitlist_entries (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users (id),
  tier_id     TEXT NOT NULL REFERENCES ticket_tiers (id),
  quantity    INTEGER NOT NULL
              CHECK (typeof(quantity) = 'integer' AND quantity BETWEEN 1 AND 10),
  status      TEXT NOT NULL DEFAULT 'waiting'
              CHECK (
                status IN (
                  'waiting',
                  'offered',
                  'accepted',
                  'expired',
                  'cancelled'
                )
              ),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

-- Build 8: Time-limited offers for people on the waitlist.
CREATE TABLE IF NOT EXISTS waitlist_offers (
  id          TEXT PRIMARY KEY,
  entry_id    TEXT NOT NULL REFERENCES waitlist_entries (id),
  tier_id     TEXT NOT NULL REFERENCES ticket_tiers (id),
  quantity    INTEGER NOT NULL
              CHECK (typeof(quantity) = 'integer' AND quantity BETWEEN 1 AND 10),
  status      TEXT NOT NULL DEFAULT 'offered'
              CHECK (status IN ('offered', 'accepted', 'expired')),
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL
);

-- Keep waitlist entries in FIFO order.
CREATE INDEX IF NOT EXISTS waitlist_entries_fifo
ON waitlist_entries (tier_id, created_at, id);

-- A user cannot join the same tier twice while waiting or holding an offer.
CREATE UNIQUE INDEX IF NOT EXISTS waitlist_entries_active_user_tier
ON waitlist_entries (user_id, tier_id)
WHERE status IN ('waiting', 'offered');

-- A tier can have only one active offer at a time.
CREATE UNIQUE INDEX IF NOT EXISTS waitlist_offers_one_active_per_tier
ON waitlist_offers (tier_id)
WHERE status = 'offered';

CREATE INDEX IF NOT EXISTS ticket_tiers_event_id
ON ticket_tiers (event_id);

CREATE INDEX IF NOT EXISTS bookings_tier_id
ON bookings (tier_id);

CREATE INDEX IF NOT EXISTS bookings_user_id
ON bookings (user_id);


-- Build 9: Persist mock payment charges across server restarts.
CREATE TABLE IF NOT EXISTS mock_charges (
  charge_id       TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  amount_cents    INTEGER NOT NULL
                  CHECK (
                    typeof(amount_cents) = 'integer'
                    AND amount_cents >= 0
                  ),
  created_at      TEXT NOT NULL
);

-- Build 9: Persist successful refunds and prevent duplicate refund keys.
CREATE TABLE IF NOT EXISTS mock_refunds (
  refund_id       TEXT PRIMARY KEY,
  charge_id       TEXT NOT NULL REFERENCES mock_charges (charge_id),
  idempotency_key TEXT NOT NULL UNIQUE,
  amount_cents    INTEGER NOT NULL
                  CHECK (
                    typeof(amount_cents) = 'integer'
                    AND amount_cents >= 0
                  ),
  created_at      TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS mock_refunds_charge_id
ON mock_refunds (charge_id);

-- Build 11: Shared rate-limit counters for multiple server instances.
CREATE TABLE IF NOT EXISTS rate_limits (
  bucket_key TEXT PRIMARY KEY,
  request_count INTEGER NOT NULL
    CHECK (typeof(request_count) = 'integer' AND request_count >= 1),
  reset_at INTEGER NOT NULL
    CHECK (typeof(reset_at) = 'integer')
);

CREATE INDEX IF NOT EXISTS rate_limits_reset_at
ON rate_limits (reset_at);
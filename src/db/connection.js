// Build 5: open a SQLite database with node:sqlite (built into Node 22.13+).
//
// openDatabase(':memory:') gives a fresh, empty database that disappears when it
// is closed. Tests use that. The server passes a file path, so data survives a
// restart.

import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

export const MEMORY = ':memory:';

export function openDatabase(path = MEMORY) {
  if (path !== MEMORY) mkdirSync(dirname(path), { recursive: true });

  const db = new DatabaseSync(path);
  // SQLite does not check FOREIGN KEY constraints unless it is asked to.
  db.exec('PRAGMA foreign_keys = ON;');
  if (path !== MEMORY) {
    // Readers do not block the writer, and a second process waits up to 5 s
    // for a lock instead of failing at once.
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA busy_timeout = 5000;');
  }
  db.exec(SCHEMA);
  // A database made before Build 9 has no password_hash column. CREATE TABLE IF
  // NOT EXISTS does not change an existing table, so add the column here.
  const userColumns = db.prepare('PRAGMA table_info(users)').all().map((column) => column.name);
  if (!userColumns.includes('password_hash')) db.exec('ALTER TABLE users ADD COLUMN password_hash TEXT');
  // Build 10: add account status to existing users.
  if (!userColumns.includes('is_active')) {
    db.exec('ALTER TABLE users ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))');
  }
  // Build 8: add refund details to existing bookings without deleting data.
  const bookingColumns = db.prepare('PRAGMA table_info(bookings)').all().map((column) => column.name);

  if (!bookingColumns.includes('refund_cents')) {
    db.exec('ALTER TABLE bookings ADD COLUMN refund_cents INTEGER CHECK (refund_cents IS NULL OR (typeof(refund_cents) = \'integer\' AND refund_cents >= 0))');
  }

  if (!bookingColumns.includes('refund_id')) {
    db.exec('ALTER TABLE bookings ADD COLUMN refund_id TEXT');
  }

  if (!bookingColumns.includes('refunded_at')) {
    db.exec('ALTER TABLE bookings ADD COLUMN refunded_at TEXT');
  }

  if (!bookingColumns.includes('checked_in_at')) {
    db.exec('ALTER TABLE bookings ADD COLUMN checked_in_at TEXT');
  }

  // Build 8: migrate existing databases to support expired bookings.
  const currentBookingSql = db.prepare(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'bookings'",
  ).get()?.sql ?? '';

  if (!currentBookingSql.includes("'expired'")) {
    db.exec('BEGIN IMMEDIATE');

    try {
      db.exec(`
        CREATE TABLE bookings_new (
          id            TEXT PRIMARY KEY,
          reference     TEXT NOT NULL UNIQUE,
          user_id       TEXT NOT NULL REFERENCES users (id),
          event_id      TEXT NOT NULL REFERENCES events (id),
          tier_id       TEXT NOT NULL REFERENCES ticket_tiers (id),
          quantity      INTEGER NOT NULL CHECK (typeof(quantity) = 'integer' AND quantity BETWEEN 1 AND 10),
          amount_cents  INTEGER NOT NULL CHECK (typeof(amount_cents) = 'integer' AND amount_cents >= 0),
          status        TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'cancelled', 'expired', 'refunded', 'checked_in')),
          charge_id     TEXT,
          created_at    TEXT NOT NULL,
          paid_at       TEXT,
          cancelled_at  TEXT,
          refund_cents  INTEGER CHECK (
            refund_cents IS NULL OR
            (typeof(refund_cents) = 'integer' AND refund_cents >= 0)
          ),
          refund_id     TEXT,
          refunded_at   TEXT,
          checked_in_at TEXT
        );

        INSERT INTO bookings_new (
          id, reference, user_id, event_id, tier_id, quantity, amount_cents,
          status, charge_id, created_at, paid_at, cancelled_at,
                   refund_cents, refund_id, refunded_at, checked_in_at
        )
        SELECT
          id, reference, user_id, event_id, tier_id, quantity, amount_cents,
          status, charge_id, created_at, paid_at, cancelled_at,
                    refund_cents, refund_id, refunded_at, checked_in_at
        FROM bookings;

        DROP TABLE bookings;
        ALTER TABLE bookings_new RENAME TO bookings;

        CREATE INDEX bookings_tier_id ON bookings (tier_id);
        CREATE INDEX bookings_user_id ON bookings (user_id);
      `);

      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  return db;
}

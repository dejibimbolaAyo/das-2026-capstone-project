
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

  // Add password_hash to databases created before the authentication changes.
  const userColumns = db
    .prepare('PRAGMA table_info(users)')
    .all()
    .map((column) => column.name);

  if (!userColumns.includes('password_hash')) {
    db.exec('ALTER TABLE users ADD COLUMN password_hash TEXT');
  }

  // Add refund_amount_cents to databases created before refund support.
  let bookingColumns = db
    .prepare('PRAGMA table_info(bookings)')
    .all()
    .map((column) => column.name);

  if (!bookingColumns.includes('refund_amount_cents')) {
    db.exec('ALTER TABLE bookings ADD COLUMN refund_amount_cents INTEGER');
  }

  // Rebuild older bookings tables to allow the expired status.
  // Existing booking records and their payment/refund details are preserved.
  const bookingTable = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'bookings'")
    .get();

  if (!bookingTable.sql.includes("'expired'")) {
    db.exec('PRAGMA foreign_keys = OFF;');

    try {
      db.exec(`
        BEGIN IMMEDIATE;

        CREATE TABLE bookings_new (
          id TEXT PRIMARY KEY,
          reference TEXT NOT NULL UNIQUE,
          user_id TEXT NOT NULL REFERENCES users (id),
          event_id TEXT NOT NULL REFERENCES events (id),
          tier_id TEXT NOT NULL REFERENCES ticket_tiers (id),
          quantity INTEGER NOT NULL CHECK (typeof(quantity) = 'integer' AND quantity BETWEEN 1 AND 10),
          amount_cents INTEGER NOT NULL CHECK (typeof(amount_cents) = 'integer' AND amount_cents >= 0),
          status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'cancelled', 'expired', 'refunded', 'checked_in')),
          charge_id TEXT,
          created_at TEXT NOT NULL,
          paid_at TEXT,
          cancelled_at TEXT,
          refund_amount_cents INTEGER
        );

        INSERT INTO bookings_new (
          id,
          reference,
          user_id,
          event_id,
          tier_id,
          quantity,
          amount_cents,
          status,
          charge_id,
          created_at,
          paid_at,
          cancelled_at,
          refund_amount_cents
        )
        SELECT
          id,
          reference,
          user_id,
          event_id,
          tier_id,
          quantity,
          amount_cents,
          status,
          charge_id,
          created_at,
          paid_at,
          cancelled_at,
          refund_amount_cents
        FROM bookings;

        DROP TABLE bookings;
        ALTER TABLE bookings_new RENAME TO bookings;

        CREATE INDEX IF NOT EXISTS bookings_tier_id ON bookings (tier_id);
        CREATE INDEX IF NOT EXISTS bookings_user_id ON bookings (user_id);

        COMMIT;
      `);
    } catch (error) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // No active transaction remains.
      }

      db.exec('PRAGMA foreign_keys = ON;');
      db.close();
      throw error;
    }

    db.exec('PRAGMA foreign_keys = ON;');
  }

  return db;
}

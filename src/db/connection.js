import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const defaultDatabasePath = path.join(projectRoot, 'data', 'ticketing.db');

export function createDatabase(databasePath = defaultDatabasePath) {
  if (databasePath !== ':memory:') {
    fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  }
  const database = new DatabaseSync(databasePath);
  database.exec('PRAGMA foreign_keys = ON');
  const schemaPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'schema.sql');
  database.exec(fs.readFileSync(schemaPath, 'utf8'));
  const bookingsTable = database.prepare(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'bookings'",
  ).get();
  if (bookingsTable?.sql && !bookingsTable.sql.includes("'refunded'")) {
    database.exec(`
      PRAGMA foreign_keys = OFF;
      BEGIN;
      ALTER TABLE bookings RENAME TO bookings_old;
      CREATE TABLE bookings (
        id TEXT PRIMARY KEY,
        reference TEXT NOT NULL UNIQUE,
        user_id TEXT NOT NULL,
        tier_id TEXT NOT NULL,
        quantity INTEGER NOT NULL CHECK (quantity > 0),
        amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
        status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'cancelled', 'refunded')),
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id),
        FOREIGN KEY (tier_id) REFERENCES ticket_tiers(id) ON DELETE CASCADE
      );
      INSERT INTO bookings (
        id, reference, user_id, tier_id, quantity, amount_cents, status, created_at
      )
      SELECT id, reference, user_id, tier_id, quantity, amount_cents, status, created_at
      FROM bookings_old;
      DROP TABLE bookings_old;
      COMMIT;
      PRAGMA foreign_keys = ON;
    `);
  }
  const userColumns = new Set(
    database.prepare('PRAGMA table_info(users)').all().map((column) => column.name),
  );
  if (!userColumns.has('email')) database.exec('ALTER TABLE users ADD COLUMN email TEXT');
  if (!userColumns.has('password_hash')) database.exec('ALTER TABLE users ADD COLUMN password_hash TEXT');
  if (!userColumns.has('role')) {
    database.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'attendee'");
  }
  const bookingColumns = new Set(
    database.prepare('PRAGMA table_info(bookings)').all().map((column) => column.name),
  );
  if (!bookingColumns.has('checked_in_at')) {
    database.exec('ALTER TABLE bookings ADD COLUMN checked_in_at TEXT');
  }
  database.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users(email)');
  return database;
}

let sharedDatabase;

export function getDatabase(databasePath = defaultDatabasePath) {
  if (!sharedDatabase) sharedDatabase = createDatabase(databasePath);
  return sharedDatabase;
}

export function closeDatabase() {
  if (sharedDatabase) {
    sharedDatabase.close();
    sharedDatabase = undefined;
  }
}

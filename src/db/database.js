
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));

const databasePath = path.join(currentDirectory, '../../data/events.db');

// Create the data directory if it does not exist.
fs.mkdirSync(path.dirname(databasePath), { recursive: true });

export const database = new DatabaseSync(databasePath);

// Enable foreign key support.
database.exec('PRAGMA foreign_keys = ON');

// Create database tables.
database.exec(`
  CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
    data TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS tiers (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL,
    data TEXT NOT NULL,
    FOREIGN KEY (event_id) REFERENCES events(id)
  );

  CREATE TABLE IF NOT EXISTS bookings (
    reference TEXT PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    tier_id TEXT NOT NULL,
    data TEXT NOT NULL,
    FOREIGN KEY (tier_id) REFERENCES tiers(id)
  );

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL COLLATE NOCASE UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS waitlist_entries (
    id TEXT PRIMARY KEY,
    tier_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    data TEXT NOT NULL,
    FOREIGN KEY (tier_id) REFERENCES tiers(id)
  );
`);

console.log('SQLite database connected successfully');

// Create indexes for frequently queried columns.
database.exec(`
  CREATE INDEX IF NOT EXISTS idx_tiers_event_id
  ON tiers(event_id);

  CREATE INDEX IF NOT EXISTS idx_bookings_tier_id
  ON bookings(tier_id);

  CREATE INDEX IF NOT EXISTS idx_waitlist_tier_status
  ON waitlist_entries(tier_id, status, created_at);
`);

// Build 9: add check-in tracking to existing databases.
const bookingColumns = database
  .prepare('PRAGMA table_info(bookings)')
  .all();

if (!bookingColumns.some(column => column.name === 'checked_in_at')) {
  database.exec(`
    ALTER TABLE bookings
    ADD COLUMN checked_in_at TEXT
  `);
}

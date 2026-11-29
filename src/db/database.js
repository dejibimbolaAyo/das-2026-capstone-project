
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));

const databasePath = path.join(currentDirectory, '../../data/events.db');

export const database = new DatabaseSync(databasePath);

// Enable foreign key support
database.exec('PRAGMA foreign_keys = ON');

// Create database tables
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
`);

console.log('SQLite database connected successfully');
// Create indexes for frequently queried columns
database.exec(`
  CREATE INDEX IF NOT EXISTS idx_tiers_event_id
  ON tiers(event_id);

  CREATE INDEX IF NOT EXISTS idx_bookings_tier_id
  ON bookings(tier_id);
`);
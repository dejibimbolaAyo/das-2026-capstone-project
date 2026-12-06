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

function addColumnIfMissing(db, table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all().map((existing) => existing.name);
  if (!columns.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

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
  // CREATE TABLE IF NOT EXISTS does not change an existing table, so a database
  // made before a column was added gets that column here.
  addColumnIfMissing(db, 'users', 'password_hash', 'TEXT');
  addColumnIfMissing(
    db,
    'bookings',
    'refund_cents',
    "INTEGER CHECK (refund_cents IS NULL OR (typeof(refund_cents) = 'integer' AND refund_cents >= 0))",
  );
  addColumnIfMissing(db, 'bookings', 'expired_at', 'TEXT');
  addColumnIfMissing(db, 'bookings', 'checked_in_at', 'TEXT');
  return db;
}

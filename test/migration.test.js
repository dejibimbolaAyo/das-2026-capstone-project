import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../src/db/connection.js';

describe('opening a database made before Build 8 or 9', () => {
  it('adds the new booking columns and tables, and keeps the old rows', () => {
    const directory = mkdtempSync(join(tmpdir(), 'ticketing-'));
    const path = join(directory, 'old.db');
    try {
      const old = new DatabaseSync(path);
      old.exec(`
        CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT, email TEXT UNIQUE, role TEXT, password_hash TEXT, created_at TEXT NOT NULL DEFAULT '');
        CREATE TABLE events (id TEXT PRIMARY KEY, organizer_id TEXT NOT NULL, title TEXT NOT NULL, city TEXT NOT NULL, venue TEXT NOT NULL DEFAULT '', starts_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft');
        CREATE TABLE ticket_tiers (id TEXT PRIMARY KEY, event_id TEXT NOT NULL, name TEXT NOT NULL, price_cents INTEGER NOT NULL, capacity INTEGER NOT NULL, sold INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE bookings (id TEXT PRIMARY KEY, reference TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL, event_id TEXT NOT NULL, tier_id TEXT NOT NULL, quantity INTEGER NOT NULL, amount_cents INTEGER NOT NULL, status TEXT NOT NULL, charge_id TEXT, created_at TEXT NOT NULL, paid_at TEXT, cancelled_at TEXT);
        INSERT INTO bookings VALUES ('b1', 'OLD12345', 'u1', 'e1', 't1', 1, 100, 'paid', NULL, '2026-01-01T00:00:00.000Z', NULL, NULL);
      `);
      old.close();

      const db = openDatabase(path);
      const columns = db.prepare('PRAGMA table_info(bookings)').all().map((column) => column.name);
      assert.ok(['refund_cents', 'expired_at', 'checked_in_at'].every((column) => columns.includes(column)));
      for (const table of ['waitlist_entries', 'event_staff']) {
        assert.ok(db.prepare('SELECT name FROM sqlite_master WHERE name = ?').get(table), `${table} was not created`);
      }
      assert.equal(db.prepare('SELECT reference FROM bookings').get().reference, 'OLD12345');
      db.close();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

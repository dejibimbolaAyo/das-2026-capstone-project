import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { up as addPasswordHash } from './migrations/001-password-hash.js';
import { up as addBuild8Schema } from './migrations/002-build-8.js';
import { up as addCheckin } from './migrations/003-checkin.js';

const SCHEMA = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

const MIGRATIONS = [
  { version: 1, up: addPasswordHash },
  { version: 2, up: addBuild8Schema },
  { version: 3, up: addCheckin }
];

export const MEMORY = ':memory:';

function runMigrations(db) {
  const currentVersion = db.prepare('PRAGMA user_version').get().user_version;

  for (const migration of MIGRATIONS) {
    if (migration.version <= currentVersion) continue;

    db.exec('BEGIN IMMEDIATE');

    try {
      migration.up(db);
      db.exec(`PRAGMA user_version = ${migration.version}`);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
}

export function openDatabase(path = MEMORY) {
  if (path !== MEMORY) mkdirSync(dirname(path), { recursive: true });

  const db = new DatabaseSync(path);

  db.exec('PRAGMA foreign_keys = ON;');

  if (path !== MEMORY) {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA busy_timeout = 5000;');
  }

  db.exec(SCHEMA);
  runMigrations(db);

  return db;
}

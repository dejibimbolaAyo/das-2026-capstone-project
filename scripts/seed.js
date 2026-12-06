import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createEventService } from '../src/services/eventService.js';

const config = loadConfig();
const db = openDatabase(config.dbPath);
const repo = createSqliteRepository(db);
const events = createEventService({ repo });

const event = await events.createEvent('org1', {
  title: 'Lagos Tech Meetup',
  city: 'Lagos',
  venue: 'Yaba Hub',
  startsAt: '2026-12-20T17:00:00Z',
});
const tier = await events.addTier('org1', event.id, {
  name: 'General',
  priceCents: 500000,
  capacity: 10,
});
await events.publishEvent('org1', event.id);

console.log('Seeded database at:', config.dbPath);
console.log('Event ID:', event.id);
console.log('Tier ID: ', tier.id);
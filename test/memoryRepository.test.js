import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryRepository } from '../src/repositories/memory.js';

test('a saved event can be read back, and an unknown id gives undefined', async () => {
  const repo = createMemoryRepository();
  await repo.insertEvent({ id: 'e1', title: 'Jazz', status: 'draft' });
  assert.deepEqual(await repo.getEvent('e1'), { id: 'e1', title: 'Jazz', status: 'draft' });
  assert.equal(await repo.getEvent('nope'), undefined);
});

test('the repository hands out copies, so callers cannot change stored data by accident', async () => {
  const repo = createMemoryRepository();
  await repo.insertTier({ id: 't1', eventId: 'e1', sold: 0 });
  const copy = await repo.getTier('t1');
  copy.sold = 999;
  assert.equal((await repo.getTier('t1')).sold, 0);
});

test('update changes only the given fields; an unknown id gives undefined', async () => {
  const repo = createMemoryRepository();
  await repo.insertTier({ id: 't1', eventId: 'e1', capacity: 5, sold: 0 });
  assert.deepEqual(await repo.updateTier('t1', { sold: 2 }), { id: 't1', eventId: 'e1', capacity: 5, sold: 2 });
  assert.equal(await repo.updateTier('nope', { sold: 1 }), undefined);
});

test('tiers are listed per event', async () => {
  const repo = createMemoryRepository();
  await repo.insertTier({ id: 't1', eventId: 'e1' });
  await repo.insertTier({ id: 't2', eventId: 'e2' });
  await repo.insertTier({ id: 't3', eventId: 'e1' });
  assert.deepEqual((await repo.listTiersByEvent('e1')).map((t) => t.id), ['t1', 't3']);
  assert.deepEqual(await repo.listTiersByEvent('none'), []);
});

test('a booking is found by its reference', async () => {
  const repo = createMemoryRepository();
  await repo.insertBooking({ id: 'b1', reference: 'ABCD2345', status: 'pending' });
  assert.equal((await repo.getBookingByReference('ABCD2345')).id, 'b1');
  assert.equal(await repo.getBookingByReference('ZZZZ'), undefined);
  assert.equal((await repo.updateBooking('ABCD2345', { status: 'paid' })).status, 'paid');
});
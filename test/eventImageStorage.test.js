import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEventImageStorage } from '../src/services/eventImageStorage.js';

const ONE_PIXEL_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lfoAAAAASUVORK5CYII=';

test('event cover storage writes a validated local image', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'event-covers-'));
  try {
    const storage = createEventImageStorage({ directory });
    const imageUrl = await storage.save({
      eventId: 'event-test',
      contentType: 'image/png',
      base64: ONE_PIXEL_PNG,
    });

    assert.equal(imageUrl, '/uploads/events/event-test.png');
    assert.deepEqual(await readFile(join(directory, 'event-test.png')), Buffer.from(ONE_PIXEL_PNG, 'base64'));
    await assert.rejects(
      storage.save({ eventId: 'bad-type', contentType: 'image/svg+xml', base64: ONE_PIXEL_PNG }),
      { code: 'VALIDATION' },
    );
    await assert.rejects(
      storage.save({ eventId: 'bad-content', contentType: 'image/png', base64: Buffer.from('not an image').toString('base64') }),
      { code: 'VALIDATION' },
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

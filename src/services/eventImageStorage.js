import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DomainError } from '../domain/errors.js';
import { EVENT_IMAGE_DIRECTORY } from '../config.js';

export const MAX_EVENT_IMAGE_BYTES = 2 * 1024 * 1024;

const IMAGE_TYPES = {
  'image/jpeg': {
    extension: 'jpg',
    matches: (data) => data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff,
  },
  'image/png': {
    extension: 'png',
    matches: (data) => data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  'image/webp': {
    extension: 'webp',
    matches: (data) =>
      data.length >= 12 &&
      data.toString('ascii', 0, 4) === 'RIFF' &&
      data.toString('ascii', 8, 12) === 'WEBP',
  },
};

export function createEventImageStorage({ directory = EVENT_IMAGE_DIRECTORY } = {}) {
  return {
    async save({ eventId, contentType, base64 }) {
      const imageType = IMAGE_TYPES[contentType];
      if (!imageType || typeof base64 !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64)) {
        throw new DomainError('VALIDATION', 'Choose a valid PNG, JPEG, or WebP image');
      }

      const data = Buffer.from(base64, 'base64');
      if (
        data.length === 0 ||
        data.length > MAX_EVENT_IMAGE_BYTES ||
        data.toString('base64') !== base64 ||
        !imageType.matches(data)
      ) {
        throw new DomainError('VALIDATION', 'Image must be a valid PNG, JPEG, or WebP file no larger than 2 MB');
      }

      await mkdir(directory, { recursive: true });
      const filename = `${eventId}.${imageType.extension}`;
      await writeFile(join(directory, filename), data);
      return `/uploads/events/${filename}`;
    },
  };
}

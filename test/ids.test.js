import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  newId,
  newReference,
  referenceCode,
} from '../src/domain/ids.js';

describe('ID and reference generation', () => {
  it('generates a valid UUID', () => {
    const id = newId();

    assert.match(
      id,
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    );
  });

  it('generates an eight-character reference by default', () => {
    const reference = newReference();

    assert.equal(reference.length, 8);
    assert.match(reference, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/);
  });

  it('supports a custom reference length', () => {
    const reference = newReference(12);

    assert.equal(reference.length, 12);
    assert.match(reference, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{12}$/);
  });

  it('keeps referenceCode as a backward-compatible alias', () => {
    const reference = referenceCode();

    assert.equal(reference.length, 8);
    assert.match(reference, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/);
  });

  it('generates different references across repeated calls', () => {
    const first = newReference();
    const second = newReference();

    assert.notEqual(first, second);
  });

  it('rejects invalid reference lengths', () => {
    for (const length of [0, -1, 1.5, '8', null, NaN]) {
      assert.throws(
        () => newReference(length),
        {
          name: 'TypeError',
          message: 'Reference length must be a positive integer',
        }
      );
    }
  });
});

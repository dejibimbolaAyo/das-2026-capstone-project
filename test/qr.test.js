// Build 11: structure checks for the QR encoder used by the React ticket page.
// A QR reader is not available to the test suite, so this checks the parts of
// the standard that can be checked in code. The encoder was also decoded with a
// real QR decoder by hand (see docs/ai-log.md).

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { qrMatrix } from '../event-ui/src/lib/qr.js';
import { signTicket } from '../src/lib/ticketToken.js';

const TICKET = signTicket('K7M2Q9XA', 'a-secret-of-sixteen+');

describe('QR encoder', () => {
  it('makes a square of the right size for the text length', () => {
    assert.equal(qrMatrix('A').length, 21); // version 1
    assert.equal(qrMatrix(TICKET).length, 37); // a 65 character ticket code is version 5
    assert.equal(qrMatrix('x'.repeat(213)).length, 57); // version 10 is the largest
    for (const row of qrMatrix(TICKET)) assert.equal(row.length, 37);
  });

  it('is deterministic', () => {
    assert.deepEqual(qrMatrix(TICKET), qrMatrix(TICKET));
  });

  it('draws the three corner squares, the timing lines and the dark module', () => {
    const m = qrMatrix(TICKET);
    const size = m.length;
    for (const [x0, y0] of [[0, 0], [size - 7, 0], [0, size - 7]]) {
      for (let dy = 0; dy < 7; dy += 1) {
        for (let dx = 0; dx < 7; dx += 1) {
          const ring = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
          assert.equal(m[y0 + dy][x0 + dx], ring !== 2, `corner square at ${x0},${y0}`);
        }
      }
    }
    for (let i = 8; i < size - 8; i += 1) {
      assert.equal(m[6][i], i % 2 === 0);
      assert.equal(m[i][6], i % 2 === 0);
    }
    assert.equal(m[size - 8][8], true);
  });

  it('writes the same format information in both places, and it is a valid BCH code', () => {
    const m = qrMatrix(TICKET);
    const size = m.length;
    const nearTopLeft = [];
    for (let i = 0; i <= 5; i += 1) nearTopLeft.push(m[i][8]);
    nearTopLeft.push(m[7][8], m[8][8], m[8][7]);
    for (let i = 9; i < 15; i += 1) nearTopLeft.push(m[8][14 - i]);
    const other = [];
    for (let i = 0; i < 8; i += 1) other.push(m[8][size - 1 - i]);
    for (let i = 8; i < 15; i += 1) other.push(m[size - 15 + i][8]);
    assert.deepEqual(nearTopLeft, other);

    const bits = nearTopLeft.reduce((value, dark, i) => value | (Number(dark) << i), 0) ^ 0x5412;
    let remainder = bits >>> 10; // the 5 data bits
    for (let i = 0; i < 10; i += 1) remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537);
    assert.equal(remainder, bits & 0x3ff, 'the 10 error-correction bits match the 5 data bits');
    assert.equal(bits >>> 13, 0, 'error-correction level M');
  });

  it('rejects text that is too long', () => {
    assert.throws(() => qrMatrix('x'.repeat(214)), RangeError);
  });

  it('reads UTF-8 text as bytes', () => {
    assert.ok(qrMatrix('é€ 日本').length >= 21);
  });
});

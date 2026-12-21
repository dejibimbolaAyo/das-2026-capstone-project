import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  signTicketToken,
  verifyTicketToken,
} from '../src/lib/ticketToken.js';

const SECRET = 'ticket-test-secret-that-is-at-least-32-characters';
const OTHER_SECRET = 'another-ticket-test-secret-at-least-32-characters';

describe('ticket token signing and verification', () => {
  it('creates and verifies a valid ticket token', () => {
    const token = signTicketToken('BOOK-123', SECRET, {
      now: () => 1_700_000_000_000,
    });

    const claims = verifyTicketToken(token, SECRET, {
      now: () => 1_700_000_000_000,
    });

    assert.deepEqual(claims, {
      bookingReference: 'BOOK-123',
      issuedAt: 1_700_000_000,
    });
  });

  it('rejects an edited booking reference', () => {
    const token = signTicketToken('BOOK-123', SECRET);
    const [payload, signature] = token.split('.');

    const editedPayload = Buffer.from(
      JSON.stringify({
        bookingReference: 'BOOK-999',
        issuedAt: Math.floor(Date.now() / 1000),
      }),
    ).toString('base64url');

    assert.equal(
      verifyTicketToken(`${editedPayload}.${signature}`, SECRET),
      null,
    );
  });

  it('rejects a token signed with another secret', () => {
    const token = signTicketToken('BOOK-123', OTHER_SECRET);

    assert.equal(verifyTicketToken(token, SECRET), null);
  });

  it('rejects malformed tokens', () => {
    for (const token of ['', 'abc', 'a.b.c', 'a.b', undefined]) {
      assert.equal(verifyTicketToken(token, SECRET), null);
    }
  });

  it('rejects a token issued in the future', () => {
    const token = signTicketToken('BOOK-123', SECRET, {
      now: () => 2_000_000_000_000,
    });

    assert.equal(
      verifyTicketToken(token, SECRET, {
        now: () => 1_900_000_000_000,
      }),
      null,
    );
  });

  it('includes only the booking reference and issue time', () => {
    const token = signTicketToken('BOOK-123', SECRET);
    const [payload] = token.split('.');
    const claims = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    );

    assert.deepEqual(Object.keys(claims).sort(), [
      'bookingReference',
      'issuedAt',
    ]);
    assert.equal('email' in claims, false);
    assert.equal('name' in claims, false);
  });
});

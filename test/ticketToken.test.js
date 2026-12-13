import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { signTicket, verifyTicket } from '../src/lib/ticketToken.js';

const SECRET = 'ticket-secret-ticket-secret';

describe('ticket tokens', () => {
  it('round-trips the booking reference', () => {
    const code = signTicket('ABC123', SECRET);
    assert.equal(verifyTicket(code, SECRET).reference, 'ABC123');
  });

  it('rejects an edited payload', () => {
    const [, signature] = signTicket('ABC123', SECRET).split('.');
    const forged = Buffer.from(JSON.stringify({ r: 'ZZZ999', iat: 1 })).toString('base64url');
    assert.equal(verifyTicket(`${forged}.${signature}`, SECRET), null);
  });

  it('rejects a token signed with a different secret', () => {
    const code = signTicket('ABC123', 'another-secret-another-secret');
    assert.equal(verifyTicket(code, SECRET), null);
  });

  it('rejects garbage without throwing', () => {
    for (const bad of ['', 'abc', 'a.b.c', 'a.', undefined, null]) {
      assert.equal(verifyTicket(bad, SECRET), null);
    }
  });

  it('puts only the reference and issue time in the code', () => {
    const [payload] = signTicket('ABC123', SECRET).split('.');
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
    assert.deepEqual(Object.keys(claims).sort(), ['iat', 'r']);
  });

  it('refuses a secret shorter than 16 characters', () => {
    assert.throws(() => signTicket('ABC123', 'short'), TypeError);
    assert.throws(() => verifyTicket('x.y', 'short'), TypeError);
  });
});
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { signTicket, verifyTicket } from '../src/lib/ticketToken.js';

const SECRET = 'ticket-secret-ticket-secret';
const OTHER_SECRET = 'another-secret-another-secret';
const ISSUED_AT = '2026-06-01T12:00:00.000Z';

const sign = (reference = 'ABCD2345') => signTicket({ reference, issuedAt: ISSUED_AT }, SECRET);

describe('ticket token', () => {
  it('verifies a token it signed and returns the reference and issue time', () => {
    const ticket = verifyTicket(sign(), SECRET);

    assert.equal(ticket.reference, 'ABCD2345');
    assert.equal(ticket.issuedAt.toISOString(), ISSUED_AT);
  });

  it('is the same every time for the same booking', () => {
    assert.equal(sign(), sign());
  });

  it('holds only the reference and the issue time, nothing personal', () => {
    const [version, reference, seconds, signature, ...rest] = sign().split('.');

    assert.deepEqual(rest, []);
    assert.equal(version, 'v1');
    assert.equal(reference, 'ABCD2345');
    assert.equal(seconds, String(Date.parse(ISSUED_AT) / 1000));
    assert.match(signature, /^[A-Za-z0-9_-]+$/);
  });

  it('rejects a token with the reference edited', () => {
    const [version, , seconds, signature] = sign().split('.');

    assert.equal(verifyTicket([version, 'ZZZZ9999', seconds, signature].join('.'), SECRET), null);
  });

  it('rejects a token with the issue time edited', () => {
    const [version, reference, , signature] = sign().split('.');

    assert.equal(verifyTicket([version, reference, '1', signature].join('.'), SECRET), null);
  });

  it('rejects a token signed with another secret', () => {
    assert.equal(verifyTicket(signTicket({ reference: 'ABCD2345', issuedAt: ISSUED_AT }, OTHER_SECRET), SECRET), null);
  });

  it('rejects a changed, shortened or removed signature', () => {
    const token = sign();
    const lastCharacter = token.at(-1) === 'A' ? 'B' : 'A';

    for (const bad of [`${token.slice(0, -1)}${lastCharacter}`, token.slice(0, -5), token.slice(0, token.lastIndexOf('.') + 1)]) {
      assert.equal(verifyTicket(bad, SECRET), null);
    }
  });

  it('rejects anything that is not a ticket token', () => {
    for (const bad of ['', 'hello', 'a.b.c', 'v2.ABCD2345.1.sig', 'v1.abcd2345.1.sig', `${sign()}.extra`, undefined, null, 42, {}]) {
      assert.equal(verifyTicket(bad, SECRET), null);
    }
  });

  it('refuses to sign without a proper secret, reference or time', () => {
    assert.throws(() => signTicket({ reference: 'ABCD2345', issuedAt: ISSUED_AT }, 'short'), TypeError);
    assert.throws(() => signTicket({ reference: 'not valid', issuedAt: ISSUED_AT }, SECRET), TypeError);
    assert.throws(() => signTicket({ reference: 'ABCD2345', issuedAt: 'never' }, SECRET), TypeError);
  });
});

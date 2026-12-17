import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { signTicket, verifyTicket } from '../src/lib/tickets.js';

const SECRET = 'ticket-signing-secret-for-tests';
const payload = {
  ticketId: 'ticket-1',
  eventId: 'event-1',
  bookingRef: 'ABCDEFGH',
  issuedAt: '2026-12-17T12:00:00.000Z',
};

describe('signed ticket tokens', () => {
  it('signs the required payload and verifies it', () => {
    const token = signTicket(payload, SECRET);
    assert.equal(token.split('.').length, 2);
    assert.deepEqual(verifyTicket(token, SECRET), payload);
  });

  it('rejects a tampered payload', () => {
    const token = signTicket(payload, SECRET);
    const [encoded] = token.split('.');
    const changed = Buffer.from(JSON.stringify({ ...payload, eventId: 'other-event' })).toString('base64url');
    assert.notEqual(changed, encoded);
    assert.equal(verifyTicket(`${changed}.${token.split('.')[1]}`, SECRET), null);
  });

  it('rejects a token signed with the wrong secret', () => {
    assert.equal(verifyTicket(signTicket(payload, SECRET), 'different-ticket-secret'), null);
  });

  it('rejects an alg-none payload and any unexpected token shape', () => {
    const algNone = Buffer.from(JSON.stringify({ ...payload, alg: 'none' })).toString('base64url');
    const validSignatureForPayload = signTicket(payload, SECRET).split('.')[1];
    assert.equal(verifyTicket(`${algNone}.${validSignatureForPayload}`, SECRET), null);
    assert.equal(verifyTicket(`${algNone}.`, SECRET), null);
  });

  it('fails clearly when no signing secret is provided', () => {
    assert.throws(() => signTicket(payload, ''), /TICKET_SECRET is required/);
    assert.throws(() => verifyTicket('a.b', ''), /TICKET_SECRET is required/);
  });
});


import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { validateProductionSecrets } from '../src/server.js';

describe('production secret validation', () => {
  const validAuthSecret = 'a'.repeat(32);
  const validTicketSecret = 'b'.repeat(64);

  it('accepts two sufficiently long, different secrets', () => {
    assert.doesNotThrow(() => {
      validateProductionSecrets({
        authSecret: validAuthSecret,
        ticketSecret: validTicketSecret,
      });
    });
  });

  it('rejects a missing authentication secret', () => {
    assert.throws(
      () => validateProductionSecrets({
        authSecret: undefined,
        ticketSecret: validTicketSecret,
      }),
      /AUTH_SECRET must be set/,
    );
  });

  it('rejects an authentication secret shorter than 16 characters', () => {
    assert.throws(
      () => validateProductionSecrets({
        authSecret: 'short',
        ticketSecret: validTicketSecret,
      }),
      /AUTH_SECRET must be set/,
    );
  });

  it('rejects a missing ticket secret', () => {
    assert.throws(
      () => validateProductionSecrets({
        authSecret: validAuthSecret,
        ticketSecret: undefined,
      }),
      /TICKET_SECRET must be set/,
    );
  });

  it('rejects a ticket secret shorter than 32 characters', () => {
    assert.throws(
      () => validateProductionSecrets({
        authSecret: validAuthSecret,
        ticketSecret: 'too-short',
      }),
      /TICKET_SECRET must be set/,
    );
  });

  it('rejects identical authentication and ticket secrets', () => {
    const sameSecret = 'this-is-a-long-enough-secret-value';

    assert.throws(
      () => validateProductionSecrets({
        authSecret: sameSecret,
        ticketSecret: sameSecret,
      }),
      /must be different/,
    );
  });
});

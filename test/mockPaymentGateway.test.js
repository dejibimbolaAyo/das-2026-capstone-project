import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';

test('a normal token is approved and recorded', async () => {
  const gateway = createMockPaymentGateway();
  const result = await gateway.charge({ amountCents: 1000, reference: 'R1', token: 'tok_success' });
  assert.equal(result.approved, true);
  assert.deepEqual(gateway.charges, [{ amountCents: 1000, reference: 'R1', approved: true }]);
});

test('tok_declined is declined', async () => {
  const gateway = createMockPaymentGateway();
  const result = await gateway.charge({ amountCents: 1000, reference: 'R1', token: 'tok_declined' });
  assert.equal(result.approved, false);
  assert.equal(result.reason, 'card_declined');
});

test('no token means a normal approved payment', async () => {
  const gateway = createMockPaymentGateway();
  assert.equal((await gateway.charge({ amountCents: 1, reference: 'R1' })).approved, true);
});

test('anything that is not a token, such as a card number, is refused and never recorded', async () => {
  const gateway = createMockPaymentGateway();
  for (const token of ['4242424242424242', 'tok-visa', 'TOK_X', '', 42, {}]) {
    await assert.rejects(
      () => gateway.charge({ amountCents: 1, reference: 'R1', token }),
      (error) => error.code === 'VALIDATION',
    );
  }
  assert.equal(gateway.charges.length, 0);
});
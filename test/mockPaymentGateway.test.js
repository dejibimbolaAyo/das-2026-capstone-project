
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createMockPaymentGateway,
  SUCCESS_TOKEN,
} from '../src/lib/mockPaymentGateway.js';

test('successful refund returns a refund reference', async () => {
  const gateway = createMockPaymentGateway();

  const charge = await gateway.charge({
    amountCents: 5000,
    paymentToken: SUCCESS_TOKEN,
    idempotencyKey: 'booking-001',
  });

  const refund = await gateway.refund({
    chargeId: charge.chargeId,
    amountCents: 2500,
    idempotencyKey: 'refund-001',
  });

  assert.equal(refund.status, 'succeeded');
  assert.equal(refund.amountCents, 2500);
  assert.equal(refund.chargeId, charge.chargeId);
  assert.ok(refund.refundId.startsWith('rf_'));
  assert.equal(gateway.refundCount, 1);
});

test('repeated refund with the same key is idempotent', async () => {
  const gateway = createMockPaymentGateway();

  const charge = await gateway.charge({
    amountCents: 5000,
    paymentToken: SUCCESS_TOKEN,
    idempotencyKey: 'booking-002',
  });

  const input = {
    chargeId: charge.chargeId,
    amountCents: 5000,
    idempotencyKey: 'refund-002',
  };

  const first = await gateway.refund(input);
  const second = await gateway.refund(input);

  assert.deepEqual(second, first);
  assert.equal(gateway.refundCount, 1);
});

test('refund rejects an unknown charge', async () => {
  const gateway = createMockPaymentGateway();

  await assert.rejects(
    gateway.refund({
      chargeId: 'unknown-charge',
      amountCents: 1000,
      idempotencyKey: 'refund-003',
    }),
    /Original charge not found/,
  );
});

test('refund rejects a negative amount', async () => {
  const gateway = createMockPaymentGateway();

  const charge = await gateway.charge({
    amountCents: 5000,
    paymentToken: SUCCESS_TOKEN,
    idempotencyKey: 'booking-004',
  });

  await assert.rejects(
    gateway.refund({
      chargeId: charge.chargeId,
      amountCents: -100,
      idempotencyKey: 'refund-004',
    }),
    /non-negative integer/,
  );
});

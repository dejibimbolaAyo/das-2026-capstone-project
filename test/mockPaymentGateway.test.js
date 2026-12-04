import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createMockPaymentGateway,
  SUCCESS_TOKEN,
} from '../src/lib/mockPaymentGateway.js';

test('mock payment gateway', async (t) => {
  await t.test('refunds an existing charge', async () => {
    const gateway = createMockPaymentGateway();

    const charge = await gateway.charge({
      amountCents: 5000,
      paymentToken: SUCCESS_TOKEN,
      idempotencyKey: 'booking-1',
    });

    const refund = await gateway.refund({
      chargeId: charge.chargeId,
      amountCents: 2500,
      idempotencyKey: 'refund-booking-1',
    });

    assert.equal(refund.status, 'succeeded');
    assert.equal(refund.amountCents, 2500);
    assert.equal(refund.chargeId, charge.chargeId);
    assert.equal(gateway.refundCount, 1);
  });

  await t.test('does not refund twice with the same idempotency key', async () => {
    const gateway = createMockPaymentGateway();

    const charge = await gateway.charge({
      amountCents: 5000,
      paymentToken: SUCCESS_TOKEN,
      idempotencyKey: 'booking-2',
    });

    const details = {
      chargeId: charge.chargeId,
      amountCents: 5000,
      idempotencyKey: 'refund-booking-2',
    };

    const first = await gateway.refund(details);
    const second = await gateway.refund(details);

    assert.deepEqual(second, first);
    assert.equal(gateway.refundCount, 1);
  });

  await t.test('rejects refunds for unknown charges', async () => {
    const gateway = createMockPaymentGateway();

    await assert.rejects(
      gateway.refund({
        chargeId: 'unknown-charge',
        amountCents: 1000,
        idempotencyKey: 'refund-unknown',
      }),
      /unknown charge/
    );

    assert.equal(gateway.refundCount, 0);
  });

  await t.test('rejects a refund larger than the original charge', async () => {
    const gateway = createMockPaymentGateway();

    const charge = await gateway.charge({
      amountCents: 3000,
      paymentToken: SUCCESS_TOKEN,
      idempotencyKey: 'booking-3',
    });

    await assert.rejects(
      gateway.refund({
        chargeId: charge.chargeId,
        amountCents: 3001,
        idempotencyKey: 'refund-booking-3',
      }),
      /exceeds/
    );

    assert.equal(gateway.refundCount, 0);
  });

  await t.test('prevents cumulative refunds from exceeding the charge', async () => {
    const gateway = createMockPaymentGateway();

    const charge = await gateway.charge({
      amountCents: 5000,
      paymentToken: SUCCESS_TOKEN,
      idempotencyKey: 'booking-4',
    });

    await gateway.refund({
      chargeId: charge.chargeId,
      amountCents: 3000,
      idempotencyKey: 'refund-part-1',
    });

    await assert.rejects(
      gateway.refund({
        chargeId: charge.chargeId,
        amountCents: 2500,
        idempotencyKey: 'refund-part-2',
      }),
      /exceeds/
    );

    assert.equal(gateway.refundCount, 1);
  });

  await t.test('rejects invalid refund amounts', async () => {
    const gateway = createMockPaymentGateway();

    const charge = await gateway.charge({
      amountCents: 5000,
      paymentToken: SUCCESS_TOKEN,
      idempotencyKey: 'booking-5',
    });

    await assert.rejects(
      gateway.refund({
        chargeId: charge.chargeId,
        amountCents: 0,
        idempotencyKey: 'refund-zero',
      }),
      /positive whole number/
    );

    assert.equal(gateway.refundCount, 0);
  });
});

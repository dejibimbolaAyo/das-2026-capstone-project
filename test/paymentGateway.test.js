import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  mkdtempSync,
  rmSync,
} from 'node:fs';

import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';

describe('mock payment gateway refunds', () => {
  it('refunds a successful charge', async () => {
    const gateway = createMockPaymentGateway();

    const charge = await gateway.charge({
      amountCents: 10000,
      paymentToken: 'tok_success',
      idempotencyKey: 'booking-1',
    });

    const refund = await gateway.refund({
      chargeId: charge.chargeId,
      amountCents: 5000,
      idempotencyKey: 'refund-1',
    });

    assert.equal(refund.status, 'succeeded');
    assert.equal(refund.amountCents, 5000);
    assert.equal(gateway.refundCount, 1);
  });

  it('returns the same refund for a repeated idempotency key', async () => {
    const gateway = createMockPaymentGateway();

    const charge = await gateway.charge({
      amountCents: 10000,
      paymentToken: 'tok_success',
      idempotencyKey: 'booking-2',
    });

    const details = {
      chargeId: charge.chargeId,
      amountCents: 5000,
      idempotencyKey: 'refund-2',
    };

    const first = await gateway.refund(details);
    const second = await gateway.refund(details);

    assert.deepEqual(second, first);
    assert.equal(gateway.refundCount, 1);
  });

  it('rejects a refund greater than the remaining charge', async () => {
    const gateway = createMockPaymentGateway();

    const charge = await gateway.charge({
      amountCents: 10000,
      paymentToken: 'tok_success',
      idempotencyKey: 'booking-3',
    });

    const result = await gateway.refund({
      chargeId: charge.chargeId,
      amountCents: 12000,
      idempotencyKey: 'refund-3',
    });

    assert.equal(result.status, 'failed');
    assert.equal(gateway.refundCount, 0);
  });

  it('does not refund an unknown charge', async () => {
    const gateway = createMockPaymentGateway();

    const result = await gateway.refund({
      chargeId: 'unknown-charge',
      amountCents: 1000,
      idempotencyKey: 'refund-4',
    });

    assert.equal(result.status, 'failed');
    assert.equal(gateway.refundCount, 0);
  });

  it('does not allow separate refunds to exceed the original charge', async () => {
    const gateway = createMockPaymentGateway();

    const charge = await gateway.charge({
      amountCents: 10000,
      paymentToken: 'tok_success',
      idempotencyKey: 'booking-5',
    });

    const first = await gateway.refund({
      chargeId: charge.chargeId,
      amountCents: 7000,
      idempotencyKey: 'refund-5a',
    });

    const second = await gateway.refund({
      chargeId: charge.chargeId,
      amountCents: 4000,
      idempotencyKey: 'refund-5b',
    });

    assert.equal(first.status, 'succeeded');
    assert.equal(second.status, 'failed');
    assert.equal(gateway.refundCount, 1);
  });

  it('preserves charges and refunds after the gateway is recreated', async () => {
    const directory = mkdtempSync(
      join(tmpdir(), 'ticketing-payments-'),
    );

    const databasePath = join(directory, 'payments.db');

    let repository;

    try {
      repository = createSqliteRepository({
        path: databasePath,
      });

      const firstGateway = createMockPaymentGateway({
        storage: repository,
      });

      const charge = await firstGateway.charge({
        amountCents: 10000,
        paymentToken: 'tok_success',
        idempotencyKey: 'persistent-booking-1',
      });

      const firstRefund = await firstGateway.refund({
        chargeId: charge.chargeId,
        amountCents: 4000,
        idempotencyKey: 'persistent-refund-1',
      });

      assert.equal(firstRefund.status, 'succeeded');

      repository.close();

      repository = createSqliteRepository({
        path: databasePath,
      });

      const secondGateway = createMockPaymentGateway({
        storage: repository,
      });

      const repeatedCharge = await secondGateway.charge({
        amountCents: 10000,
        paymentToken: 'tok_success',
        idempotencyKey: 'persistent-booking-1',
      });

      assert.equal(repeatedCharge.chargeId, charge.chargeId);

      const remainingRefund = await secondGateway.refund({
        chargeId: charge.chargeId,
        amountCents: 6000,
        idempotencyKey: 'persistent-refund-2',
      });

      assert.equal(remainingRefund.status, 'succeeded');

      const repeatedRefund = await secondGateway.refund({
        chargeId: charge.chargeId,
        amountCents: 6000,
        idempotencyKey: 'persistent-refund-2',
      });

      assert.deepEqual(repeatedRefund, remainingRefund);

      const excessiveRefund = await secondGateway.refund({
        chargeId: charge.chargeId,
        amountCents: 1,
        idempotencyKey: 'persistent-refund-3',
      });

      assert.equal(excessiveRefund.status, 'failed');
    } finally {
      repository?.close();

      rmSync(directory, {
        recursive: true,
        force: true,
      });
    }
  });
});
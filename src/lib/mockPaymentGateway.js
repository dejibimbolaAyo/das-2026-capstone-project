
import { newId } from '../domain/ids.js';

export const SUCCESS_TOKEN = 'tok_success';
export const DECLINED_TOKEN = 'tok_declined';

export function createMockPaymentGateway({
  delayMs = 0,
  storage,
} = {}) {
  const chargesByKey = new Map();
  const chargesById = new Map();
  const refundsByKey = new Map();
  const refundedCentsByCharge = new Map();

  let chargeCount = 0;
  let refundCount = 0;

  async function delay() {
    if (delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  async function findChargeById(chargeId) {
    return storage
      ? storage.findMockChargeById(chargeId)
      : chargesById.get(chargeId);
  }

  async function findChargeByKey(idempotencyKey) {
    return storage
      ? storage.findMockChargeByKey(idempotencyKey)
      : chargesByKey.get(idempotencyKey);
  }

  return {
    async charge({ amountCents, paymentToken, idempotencyKey }) {
      await delay();

      const previous = await findChargeByKey(idempotencyKey);
      if (previous) return previous;

      if (paymentToken !== SUCCESS_TOKEN) {
        return { status: 'declined', reason: 'Card declined' };
      }

      const result = {
        status: 'succeeded',
        chargeId: `ch_${newId()}`,
        amountCents,
      };

      if (storage) {
        const saved = await storage.saveMockCharge({
          chargeId: result.chargeId,
          idempotencyKey,
          amountCents,
        });

        chargeCount += 1;
        return saved;
      }

      chargesByKey.set(idempotencyKey, result);
      chargesById.set(result.chargeId, result);
      chargeCount += 1;

      return result;
    },

    async refund({ chargeId, amountCents, idempotencyKey }) {
      await delay();

      const previous = storage
        ? await storage.findMockRefundByKey(idempotencyKey)
        : refundsByKey.get(idempotencyKey);

      if (previous) return previous;

      const charge = await findChargeById(chargeId);

      if (!charge) {
        return { status: 'failed', reason: 'Charge not found' };
      }

      if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
        return { status: 'failed', reason: 'Invalid refund amount' };
      }

      if (storage) {
        const result = await storage.createMockRefund({
          refundId: `rf_${newId()}`,
          chargeId,
          idempotencyKey,
          amountCents,
        });

        if (result.status === 'succeeded') refundCount += 1;
        return result;
      }

      const alreadyRefunded = refundedCentsByCharge.get(chargeId) || 0;
      const remaining = charge.amountCents - alreadyRefunded;

      if (amountCents > remaining) {
        return { status: 'failed', reason: 'Refund exceeds remaining charge' };
      }

      const result = {
        status: 'succeeded',
        refundId: `rf_${newId()}`,
        chargeId,
        amountCents,
      };

      refundsByKey.set(idempotencyKey, result);
      refundedCentsByCharge.set(chargeId, alreadyRefunded + amountCents);
      refundCount += 1;

      return result;
    },

    get chargeCount() {
      return chargeCount;
    },

    get refundCount() {
      return refundCount;
    },
  };
}

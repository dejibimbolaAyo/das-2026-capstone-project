
import { newId } from '../domain/ids.js';

export const SUCCESS_TOKEN = 'tok_success';
export const DECLINED_TOKEN = 'tok_declined';

export function createMockPaymentGateway({ delayMs = 0 } = {}) {
  const chargesByKey = new Map();
  const refundsByKey = new Map();
  const chargesById = new Map();

  let chargeCount = 0;
  let refundCount = 0;

  return {
    async charge({ amountCents, paymentToken, idempotencyKey }) {
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }

      const previous = chargesByKey.get(idempotencyKey);
      if (previous) return previous;

      if (paymentToken !== SUCCESS_TOKEN) {
        return { status: 'declined', reason: 'Card declined' };
      }

      chargeCount += 1;

      const result = {
        status: 'succeeded',
        chargeId: `ch_${newId()}`,
        amountCents,
      };

      chargesByKey.set(idempotencyKey, result);
      chargesById.set(result.chargeId, result);

      return result;
    },

    async refund({ chargeId, amountCents, idempotencyKey }) {
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }

      const previous = refundsByKey.get(idempotencyKey);
      if (previous) return previous;

      if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
        throw new Error('Refund amount must be a non-negative integer in cents');
      }

      const charge = chargesById.get(chargeId);

      if (!charge) {
  throw new Error('Original charge not found');
}

if (amountCents > charge.amountCents) {
  throw new Error('Refund cannot exceed the original charge');
}
      const result = {
        status: 'succeeded',
        refundId: `rf_${newId()}`,
        chargeId,
        amountCents,
      };

      refundCount += 1;
      refundsByKey.set(idempotencyKey, result);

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

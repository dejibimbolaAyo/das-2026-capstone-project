
import { referenceCode } from '../domain/ids.js';

// Mock payment gateway for testing payments and refunds.
export function createMockPaymentGateway() {
  return {
    async charge({ decline = false } = {}) {
      if (decline) {
        return { status: 'declined' };
      }

      return {
        status: 'succeeded',
        transactionReference: referenceCode(12),
      };
    },

    async refund({ amountCents }) {
      if (!Number.isInteger(amountCents) || amountCents < 0) {
        throw new Error('Invalid refund amount');
      }

      return {
        status: 'succeeded',
        refundReference: referenceCode(12),
        amountCents,
      };
    },
  };
}

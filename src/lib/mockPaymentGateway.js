import { DomainError } from '../domain/errors.js';

const TOKEN_FORMAT = /^tok_[a-z0-9_]+$/;

export function createMockPaymentGateway() {
  const charges = [];
  const refunds = [];

  return {
    charges,
    refunds,
    async charge({ amountCents, reference, token = 'tok_success' }) {
      if (typeof token !== 'string' || !TOKEN_FORMAT.test(token)) {
        throw new DomainError(
          'VALIDATION',
          'paymentToken must look like "tok_success". Never send a card number.',
        );
      }
      const approved = token !== 'tok_declined';
      charges.push({ amountCents, reference, approved });
      return approved
        ? { approved: true, chargeId: `ch_${charges.length}` }
        : { approved: false, reason: 'card_declined' };
    },

    async refund({ amountCents, reference, chargeId }) {
      const refundId = `re_${refunds.length + 1}`;
      refunds.push({ refundId, amountCents, reference, chargeId });
      return { refunded: true, refundId, amountCents };
    },
  };
}
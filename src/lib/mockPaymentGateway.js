// Build 4: a pretend payment provider.
// It only ever sees a payment TOKEN, never a card number. Real card numbers must
// never reach our server, our logs or our database.
//   "tok_declined"  -> the card is declined
//   any other "tok_..." -> the payment succeeds

import { DomainError } from '../domain/errors.js';

const TOKEN_FORMAT = /^tok_[a-z0-9_]+$/;

export function createMockPaymentGateway() {
  const charges = []; // a record of every attempt, so tests can count them

  return {
    charges,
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
  };
}
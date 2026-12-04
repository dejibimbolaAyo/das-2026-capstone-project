import { newId } from '../domain/ids.js';

export function createSeatService({
  repository,
  now = () => new Date(),
  offerDurationMs = 5 * 60 * 1000,
}) {
  async function offerNext(tierId) {
    const currentTime = now();

    return repository.offerNextWaitlistEntry(tierId, {
      id: newId(),
      createdAt: currentTime.toISOString(),
      expiresAt: new Date(
        currentTime.getTime() + offerDurationMs,
      ).toISOString(),
    });
  }

  async function expireOffer(offerId) {
    const tierId = await repository.expireWaitlistOffer(
      offerId,
      now(),
    );

    if (!tierId) return false;

    await offerNext(tierId);
    return true;
  }

  return { offerNext, expireOffer };
}

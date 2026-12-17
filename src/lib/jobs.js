// The server and tests share this entry point; the caller owns the clock.
export async function runExpiry(now, { bookingService } = {}) {
  if (!bookingService || typeof bookingService.runExpiry !== 'function') {
    throw new TypeError('runExpiry requires a bookingService');
  }
  return bookingService.runExpiry(now);
}

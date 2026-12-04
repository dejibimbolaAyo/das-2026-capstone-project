// The API seam. Pages call only these functions and never call fetch.
// For now they read from mockData.js and return the same shapes as the real API
// (docs/api-examples.md). In Build 7 this ONE file switches to fetch('/api/...').


import { mockEvents } from './mockData.js';

const DELAY_MS = 300;
const HOLD_SECONDS = 10 * 60;
const SUCCESS_TOKEN = 'tok_success';

const events = structuredClone(mockEvents);
const bookings = new Map();
let bookingCounter = 0;

function wait() {
  return new Promise((resolve) => setTimeout(resolve, DELAY_MS));
}

function apiError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

function copy(value) {
  return structuredClone(value);
}

function lowestPrice(event) {
  if (event.tiers.length === 0) return null;
  return Math.min(...event.tiers.map((tier) => tier.priceCents));
}

function seatsLeft(event) {
  return event.tiers.reduce((sum, tier) => sum + tier.seatsLeft, 0);
}

function parseDate(value, field, { endOfDay = false } = {}) {
  if (!value) return null;

  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(value);

  if (match) {
    const [, year, month, day] = match.map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));

    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      throw apiError(400, 'VALIDATION', `Invalid ${field} date`);
    }
  }

  const timestamp = new Date(value).getTime();

  if (!Number.isFinite(timestamp)) {
    throw apiError(400, 'VALIDATION', `Invalid ${field} date`);
  }

  if (endOfDay && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(timestamp);
    date.setUTCDate(date.getUTCDate() + 1);
    return date.getTime() - 1;
  }

  return timestamp;
}

function compareText(a, b) {
  return a.toLowerCase().localeCompare(b.toLowerCase());
}

function compareTitle(a, b) {
  return compareText(a.title, b.title) || a.id.localeCompare(b.id);
}

// GET /api/events
export async function listEvents({
  q = '',
  city = '',
  from,
  to,
  maxPriceCents,
  onlyAvailable = false,
  sort = 'date',
} = {}) {
  await wait();

  const allowedSorts = ['date', 'price', 'availability'];

  if (!allowedSorts.includes(sort)) {
    throw apiError(400, 'VALIDATION', 'Unknown sort option');
  }

  if (
    maxPriceCents !== undefined &&
    (!Number.isInteger(maxPriceCents) || maxPriceCents < 0)
  ) {
    throw apiError(400, 'VALIDATION', 'Maximum price must be a non-negative integer');
  }

  const fromTime = parseDate(from, 'from');
  const toTime = parseDate(to, 'to', { endOfDay: true });
  const needle = q.trim().toLowerCase();
  const cityNeedle = city.trim().toLowerCase();

  let result = events.filter((event) => event.status === 'published');

  if (needle) {
    result = result.filter((event) =>
      `${event.title} ${event.venue}`.toLowerCase().includes(needle)
    );
  }

  if (cityNeedle) {
    result = result.filter(
      (event) => event.city.toLowerCase() === cityNeedle
    );
  }

  if (fromTime !== null) {
    result = result.filter(
      (event) => new Date(event.startsAt).getTime() >= fromTime
    );
  }

  if (toTime !== null) {
    result = result.filter(
      (event) => new Date(event.startsAt).getTime() <= toTime
    );
  }

  if (maxPriceCents !== undefined) {
    result = result.filter((event) => {
      const price = lowestPrice(event);
      return price !== null && price <= maxPriceCents;
    });
  }

  if (onlyAvailable) {
    result = result.filter((event) => seatsLeft(event) > 0);
  }

  const sorters = {
    date: (a, b) =>
      a.startsAt.slice(0, 10).localeCompare(b.startsAt.slice(0, 10)) ||
      compareTitle(a, b),

    price: (a, b) =>
      (lowestPrice(a) ?? Infinity) - (lowestPrice(b) ?? Infinity) ||
      compareTitle(a, b),

    availability: (a, b) =>
      seatsLeft(b) - seatsLeft(a) || compareTitle(a, b),
  };

  return { events: copy([...result].sort(sorters[sort])) };
}

// GET /api/events/:id
export async function getEvent(id) {
  await wait();

  const event = events.find(
    (item) => item.id === id && item.status === 'published'
  );

  if (!event) {
    throw apiError(404, 'NOT_FOUND', 'No such event');
  }

  return copy(event);
}

// POST /api/bookings
export async function createBooking({ tierId, quantity }) {
  await wait();

  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
    throw apiError(
      400,
      'VALIDATION',
      'Quantity must be a whole number from 1 to 10'
    );
  }

  const event = events.find(
    (item) =>
      item.status === 'published' &&
      item.tiers.some((tier) => tier.id === tierId)
  );

  const tier = event?.tiers.find((item) => item.id === tierId);

  if (!tier) {
    throw apiError(404, 'NOT_FOUND', 'No such ticket tier');
  }

  if (quantity > tier.seatsLeft) {
    throw apiError(
      409,
      'SOLD_OUT',
      `Only ${tier.seatsLeft} ticket(s) left in ${tier.name}`
    );
  }

  tier.sold += quantity;
  tier.seatsLeft -= quantity;

  bookingCounter += 1;

  const booking = {
    reference: `BK-${String(bookingCounter).padStart(4, '0')}`,
    eventId: event.id,
    tierId,
    quantity,
    amountCents: tier.priceCents * quantity,
    status: 'pending',
    holdUntil: new Date(
      Date.now() + HOLD_SECONDS * 1000
    ).toISOString(),
  };

  bookings.set(booking.reference, booking);

  return copy(booking);
}

// POST /api/bookings/:reference/pay
export async function pay(reference, paymentToken) {
  await wait();

  const booking = bookings.get(reference);

  if (!booking) {
    throw apiError(404, 'NOT_FOUND', 'No such booking');
  }

  if (booking.status !== 'pending') {
    throw apiError(
      409,
      'INVALID_TRANSITION',
      'Only pending bookings can be paid'
    );
  }

  if (paymentToken !== SUCCESS_TOKEN) {
    throw apiError(402, 'PAYMENT_DECLINED', 'Card declined');
  }

  booking.status = 'paid';

  return copy(booking);
}

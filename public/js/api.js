
import { mockEvents } from './mockData.js';

// Store bookings temporarily in memory
const bookings = [];
let bookingCounter = 1;

// Get all published events
export async function listEvents(filters = {}) {
  let events = mockEvents.filter(event => event.published);

  if (filters.query) {
    const query = filters.query.toLowerCase().trim();

    events = events.filter(event =>
      event.title.toLowerCase().includes(query) ||
      event.venue.toLowerCase().includes(query)
    );
  }

  if (filters.city) {
    events = events.filter(event =>
      event.city.toLowerCase() === filters.city.toLowerCase()
    );
  }

  if (filters.maxPriceCents !== undefined && filters.maxPriceCents !== '') {
    events = events.filter(event =>
      event.tiers.some(tier => tier.priceCents <= filters.maxPriceCents)
    );
  }

  if (filters.onlyAvailable) {
    events = events.filter(event =>
      event.tiers.some(tier => tier.sold < tier.capacity)
    );
  }

  if (filters.sortBy === 'price') {
    events.sort((a, b) =>
      getLowestPrice(a) - getLowestPrice(b)
    );
  } else if (filters.sortBy === 'availability') {
    events.sort((a, b) =>
      getAvailableSeats(b) - getAvailableSeats(a)
    );
  } else {
    events.sort((a, b) =>
      new Date(a.startsAt) - new Date(b.startsAt)
    );
  }

  // Return copies so the page cannot accidentally change mock data
  return events.map(event => ({
    ...event,
    tiers: event.tiers.map(tier => ({ ...tier }))
  }));
}

// Get available city names for the homepage
export async function listCities() {
  return [...new Set(
    mockEvents
      .filter(event => event.published)
      .map(event => event.city)
  )].sort();
}

// Get the cheapest ticket price for an event
function getLowestPrice(event) {
  return Math.min(...event.tiers.map(tier => tier.priceCents));
}

// Get the total available seats for an event
function getAvailableSeats(event) {
  return event.tiers.reduce(
    (total, tier) => total + tier.capacity - tier.sold,
    0
  );
}

// Get one event by its ID
export async function getEvent(eventId) {
  const event = mockEvents.find(item => item.id === eventId);

  if (!event || !event.published) {
    throw new Error('Event not found');
  }

  return {
    ...event,
    tiers: event.tiers.map(tier => ({ ...tier }))
  };
}

// Create a booking
export async function createBooking(tierId, quantity) {
  const tier = mockEvents
    .flatMap(event => event.tiers)
    .find(item => item.id === tierId);

  if (!tier) {
    throw new Error('Ticket tier not found');
  }

  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
    throw new Error('Choose between 1 and 10 tickets');
  }

  const availableSeats = tier.capacity - tier.sold;

  if (quantity > availableSeats) {
    throw new Error('Not enough tickets available');
  }

  tier.sold += quantity;

  const booking = {
    reference: `BOOK-${bookingCounter++}`,
    tierId,
    quantity,
    status: 'PENDING',
    totalCents: tier.priceCents * quantity,
    expiresAt: Date.now() + 10 * 60 * 1000
  };

  bookings.push(booking);

  return { ...booking };
}

// Make a mock payment
export async function pay(reference, cardNumber) {
  const booking = bookings.find(item => item.reference === reference);

  if (!booking) {
    throw new Error('Booking not found');
  }

  if (booking.status !== 'PENDING') {
    throw new Error('This booking cannot be paid for');
  }

  if (Date.now() >= booking.expiresAt) {
    booking.status = 'EXPIRED';
    throw new Error('Your booking has expired. Please book again.');
  }

  const cleanCardNumber = String(cardNumber || '').replace(/\s/g, '');

  if (!/^\d{12,19}$/.test(cleanCardNumber)) {
    throw new Error('Enter a valid card number.');
  }

  // Use this number to simulate a declined card
  if (cleanCardNumber === '4000000000000002') {
    throw new Error('Payment declined. Please try another card.');
  }

  booking.status = 'PAID';

  return { ...booking };
}
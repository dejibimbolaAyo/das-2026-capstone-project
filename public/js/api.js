
import { getToken } from './session.js';

async function request(path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...options.headers,
  };

  const token = getToken();

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(path, {
    ...options,
    headers,
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      result.message ||
      result.error?.message ||
      'Something went wrong. Please try again.'
    );
  }

  return result;
}

function queryString(criteria = {}) {
  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(criteria)) {
    if (value !== undefined && value !== null && value !== '') {
      params.set(key, String(value));
    }
  }

  const query = params.toString();
  return query ? `?${query}` : '';
}

// Public events
export async function listEvents(criteria = {}) {
  return request(`/api/events${queryString(criteria)}`);
}

export async function listCities() {
  const events = await listEvents();
  return [...new Set(events.map(event => event.city))].sort();
}

export async function getEvent(id) {
  return request(`/api/events/${encodeURIComponent(id)}`);
}

// Authentication
export async function signup(details) {
  return request('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify(details),
  });
}

export async function login(details) {
  return request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(details),
  });
}

export async function getCurrentUser() {
  return request('/api/auth/me');
}

// Attendee bookings
export async function createBooking(tierId, quantity) {
  return request('/api/bookings', {
    method: 'POST',
    body: JSON.stringify({ tierId, quantity }),
  });
}

export async function pay(reference, cardNumber) {
  // This is a mock payment demonstration, not a real card charge.
  const decline = cardNumber.replace(/\s/g, '') === '4000000000000002';

  return request(
    `/api/bookings/${encodeURIComponent(reference)}/pay`,
    {
      method: 'POST',
      body: JSON.stringify({ decline }),
    }
  );
}

export async function cancelBooking(reference) {
  return request(
    `/api/bookings/${encodeURIComponent(reference)}/cancel`,
    { method: 'POST' }
  );
}

export async function listMyBookings() {
  return request('/api/bookings');
}

// Organizer
export async function listOrganizerEvents() {
  return request('/api/organizer/events');
}

export async function createEvent(details) {
  return request('/api/events', {
    method: 'POST',
    body: JSON.stringify(details),
  });
}

export async function addTier(eventId, details) {
  return request(`/api/events/${encodeURIComponent(eventId)}/tiers`, {
    method: 'POST',
    body: JSON.stringify(details),
  });
}

export async function publishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/publish`, {
    method: 'POST',
  });
}

export async function unpublishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/unpublish`, {
    method: 'POST',
  });
}

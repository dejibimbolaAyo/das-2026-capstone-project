// Build 7: real API adapter.
// Pages call these functions and never call fetch directly.

import {
  clearSession,
  getToken,
  saveSession,
} from './session.js';

function apiError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

async function request(path, { method = 'GET', body } = {}) {
  const headers = {
    Accept: 'application/json',
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const token = getToken();

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(path, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  const text = await response.text();
  let data = {};

  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      throw apiError(
        response.status,
        'INVALID_RESPONSE',
        'The server returned an invalid response.',
      );
    }
  }

  if (!response.ok) {
    const error = data.error || {};

    throw apiError(
      response.status,
      error.code || 'REQUEST_FAILED',
      error.message || 'The request could not be completed.',
    );
  }

  return data;
}

// Authentication

export async function signup({ name, email, password, role = 'attendee' }) {
  const result = await request('/api/auth/signup', {
    method: 'POST',
    body: { name, email, password, role },
  });

  saveSession(result);
  return result;
}

export async function login({ email, password }) {
  const result = await request('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });

  saveSession(result);
  return result;
}

export async function getCurrentUser() {
  return request('/api/auth/me');
}

export function logout() {
  clearSession();
}

// Public event browsing

export async function listEvents({
  q = '',
  city = '',
  from,
  to,
  maxPriceCents,
  onlyAvailable = false,
  sort = 'date',
} = {}) {
  const params = new URLSearchParams();

  if (q) params.set('q', q);
  if (city) params.set('city', city);
  if (from) params.set('from', from);
  if (to) params.set('to', to);

  if (maxPriceCents !== undefined) {
    params.set('maxPriceCents', String(maxPriceCents));
  }

  if (onlyAvailable) params.set('onlyAvailable', 'true');
  if (sort) params.set('sort', sort);

  const query = params.toString();
  const result = await request(`/api/events${query ? `?${query}` : ''}`);

  return { events: result.events };
}

export async function getEvent(id) {
  return request(`/api/events/${encodeURIComponent(id)}`);
}

// Attendee bookings

export async function createBooking({ tierId, quantity }) {
  return request('/api/bookings', {
    method: 'POST',
    body: { tierId, quantity },
  });
}

export async function listMyBookings() {
  return request('/api/bookings');
}

export async function getBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}`);
}

export async function pay(reference, paymentToken) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/pay`, {
    method: 'POST',
    body: { paymentToken },
  });
}
export async function cancelBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/cancel`, {
    method: 'POST',
  });
}

// Organizer event management

export async function listMyEvents() {
  return request('/api/my/events');
}

export async function createEvent(eventDetails) {
  return request('/api/events', {
    method: 'POST',
    body: eventDetails,
  });
}

export async function addTicketTier(eventId, tierDetails) {
  return request(
    `/api/events/${encodeURIComponent(eventId)}/tiers`,
    {
      method: 'POST',
      body: tierDetails,
    },
  );
}

export async function publishEvent(eventId) {
  return request(
    `/api/events/${encodeURIComponent(eventId)}/publish`,
    { method: 'POST' },
  );
}

export async function unpublishEvent(eventId) {
  return request(
    `/api/events/${encodeURIComponent(eventId)}/unpublish`,
    { method: 'POST' },
  );
}
export async function joinWaitlist({ tierId, quantity }) {
  return request('/api/waitlist', {
    method: 'POST',
    body: { tierId, quantity },
  });
}

export async function listMyWaitlistOffers() {
  return request('/api/waitlist/offers');
}

export async function acceptWaitlistOffer(offerId) {
  return request(
    `/api/waitlist/offers/${encodeURIComponent(offerId)}/accept`,
    { method: 'POST' },
  );
}
// Tickets and check-in (Build 9)

export async function getTicket(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/ticket`);
}

export async function checkInTicket({ eventId, code }) {
  return request('/api/checkin', {
    method: 'POST',
    body: { eventId, code },
  });
}
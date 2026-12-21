
import { getToken } from './session.js';

// Send requests to the backend and handle responses consistently.
async function request(path, { method = 'GET', body, auth = true } = {}) {
  const headers = {};

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (auth) {
    const token = getToken();

    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  let response;

  try {
    response = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw Object.assign(
      new Error('Could not connect to the server. Check that it is running.'),
      { code: 'NETWORK_ERROR' },
    );
  }

  let data;

  try {
    data = await response.json();
  } catch {
    throw Object.assign(
      new Error('The server returned an invalid response.'),
      { code: 'INVALID_RESPONSE', status: response.status },
    );
  }

  if (!response.ok) {
    const details = data.error || {};

    throw Object.assign(
      new Error(details.message || 'The request failed.'),
      {
        code: details.code || 'REQUEST_FAILED',
        status: response.status,
        ...(details.checkedInAt
          ? { checkedInAt: details.checkedInAt }
          : {}),
      },
    );
  }

  return data;
}

// ---------------- AUTHENTICATION ----------------

// POST /api/auth/signup
export function signup({ name, email, password, role = 'attendee' }) {
  return request('/api/auth/signup', {
    method: 'POST',
    auth: false,
    body: { name, email, password, role },
  });
}

// POST /api/auth/login
export function login({ email, password }) {
  return request('/api/auth/login', {
    method: 'POST',
    auth: false,
    body: { email, password },
  });
}

// GET /api/auth/me
export function getMe() {
  return request('/api/auth/me');
}

// ---------------- EVENTS ----------------

// GET /api/events
export function listEvents({
  q = '',
  city = '',
  from,
  to,
  maxPriceCents,
  onlyAvailable = false,
  sort = 'date',
  limit,
  offset,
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
  if (limit !== undefined) params.set('limit', String(limit));
  if (offset !== undefined) params.set('offset', String(offset));

  const query = params.toString();

  return request(`/api/events${query ? `?${query}` : ''}`, {
    auth: false,
  });
}

// GET /api/events/:id
export function getEvent(id) {
  return request(`/api/events/${encodeURIComponent(id)}`, {
    auth: false,
  });
}

// POST /api/events
export function createEvent(event) {
  return request('/api/events', {
    method: 'POST',
    body: event,
  });
}

// POST /api/events/:id/tiers
export function addTier(eventId, tier) {
  return request(`/api/events/${encodeURIComponent(eventId)}/tiers`, {
    method: 'POST',
    body: tier,
  });
}

// POST /api/events/:id/publish
export function publishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/publish`, {
    method: 'POST',
  });
}

// POST /api/events/:id/unpublish
export function unpublishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/unpublish`, {
    method: 'POST',
  });
}

// GET /api/my/events
export function getMyEvents() {
  return request('/api/my/events');
}

// ---------------- BOOKINGS ----------------

// POST /api/bookings
export function createBooking({ tierId, quantity }) {
  return request('/api/bookings', {
    method: 'POST',
    body: { tierId, quantity },
  });
}

// GET /api/bookings
export function getMyBookings() {
  return request('/api/bookings');
}

// GET /api/bookings/:reference
export function getBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}`);
}

// POST /api/bookings/:reference/pay
export function pay(reference, paymentToken) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/pay`, {
    method: 'POST',
    body: { paymentToken },
  });
}

// POST /api/bookings/:reference/cancel
export function cancelBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/cancel`, {
    method: 'POST',
  });
}

// ---------------- CHECK-IN ----------------

// POST /api/checkin
export function checkInTicket({ eventId, token }) {
  return request('/api/checkin', {
    method: 'POST',
    body: { eventId, token },
  });
}

// ---------------- WAITLIST ----------------

// POST /api/waitlist
export function joinWaitlist({ tierId, quantity }) {
  return request('/api/waitlist', {
    method: 'POST',
    body: { tierId, quantity },
  });
}

// GET /api/waitlist
export function getMyWaitlist() {
  return request('/api/waitlist');
}

// POST /api/waitlist/:offerId/accept
export function acceptWaitlistOffer(offerId) {
  return request(
    `/api/waitlist/${encodeURIComponent(offerId)}/accept`,
    {
      method: 'POST',
    },
  );
}

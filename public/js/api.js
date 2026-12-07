import { getToken, clearSession } from './session.js';

const API_BASE = '/api';

async function request(path, { method = 'GET', body, auth = false } = {}) {
  const headers = {};

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (auth) {
    const token = getToken();
    if (!token) {
      throw Object.assign(new Error('Please log in first.'), {
        code: 'UNAUTHENTICATED',
        status: 401,
      });
    }
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const data = response.status === 204 ? null : await response.json();

  if (!response.ok) {
    const details = data?.error ?? {};
    if (response.status === 401 && auth) clearSession();

    throw Object.assign(
      new Error(details.message || 'Something went wrong. Please try again.'),
      { code: details.code || 'REQUEST_FAILED', status: response.status },
    );
  }

  return data;
}

// Public account functions
export function signup(details) {
  return request('/auth/signup', { method: 'POST', body: details });
}

export function login(credentials) {
  return request('/auth/login', { method: 'POST', body: credentials });
}

export function getMe() {
  return request('/auth/me', { auth: true });
}

// Public event functions
export function listEvents({
  q = '',
  city = '',
  maxPriceCents,
  onlyAvailable = false,
  sort = 'date',
} = {}) {
  const query = new URLSearchParams();

  if (q) query.set('q', q);
  if (city) query.set('city', city);
  if (maxPriceCents !== undefined) query.set('maxPriceCents', maxPriceCents);
  if (onlyAvailable) query.set('onlyAvailable', 'true');
  if (sort) query.set('sort', sort);

  const suffix = query.toString();
  return request(`/events${suffix ? `?${suffix}` : ''}`);
}

export function getEvent(id) {
  return request(`/events/${encodeURIComponent(id)}`);
}

// Attendee functions
export function createBooking(details) {
  return request('/bookings', {
    method: 'POST',
    body: details,
    auth: true,
  });
}

export function pay(reference, paymentToken) {
  return request(`/bookings/${encodeURIComponent(reference)}/pay`, {
    method: 'POST',
    body: { paymentToken },
    auth: true,
  });
}

export function listMyBookings() {
  return request('/bookings', { auth: true });
}

export function getMyBooking(reference) {
  return request(`/bookings/${encodeURIComponent(reference)}`, { auth: true });
}

export function cancelBooking(reference) {
  return request(`/bookings/${encodeURIComponent(reference)}/cancel`, {
    method: 'POST',
    auth: true,
  });
}

// Organizer functions
export function listMyEvents() {
  return request('/my/events', { auth: true });
}

export function createEvent(details) {
  return request('/events', {
    method: 'POST',
    body: details,
    auth: true,
  });
}

export function addTicketTier(eventId, details) {
  return request(`/events/${encodeURIComponent(eventId)}/tiers`, {
    method: 'POST',
    body: details,
    auth: true,
  });
}

export function publishEvent(eventId) {
  return request(`/events/${encodeURIComponent(eventId)}/publish`, {
    method: 'POST',
    auth: true,
  });
}

export function unpublishEvent(eventId) {
  return request(`/events/${encodeURIComponent(eventId)}/unpublish`, {
    method: 'POST',
    auth: true,
  });
}
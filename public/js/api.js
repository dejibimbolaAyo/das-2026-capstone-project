import { getToken } from './session.js';

const API_BASE = '/api';

async function request(path, {
  method = 'GET',
  body,
  auth = true,
} = {}) {
  const headers = {
    Accept: 'application/json',
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const token = auth ? getToken() : null;

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response;

  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw Object.assign(
      new Error('Cannot connect to the server. Check that it is running.'),
      { status: 0, code: 'NETWORK_ERROR' },
    );
  }

  let data;

  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const errorData = data?.error ?? {};

    throw Object.assign(
      new Error(errorData.message || `Request failed (${response.status})`),
      {
        status: response.status,
        code: errorData.code || 'REQUEST_FAILED',
      },
    );
  }

  return data;
}

// Public event browsing
export function listEvents({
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

  return request(`/events${query ? `?${query}` : ''}`, {
    auth: false,
  });
}

export function getEvent(id) {
  return request(`/events/${encodeURIComponent(id)}`, {
    auth: false,
  });
}

// Authentication
export function signup(details) {
  return request('/auth/signup', {
    method: 'POST',
    body: details,
    auth: false,
  });
}

export function login(details) {
  return request('/auth/login', {
    method: 'POST',
    body: details,
    auth: false,
  });
}

export function getMe() {
  return request('/auth/me');
}

// Attendee bookings
export function createBooking({ tierId, quantity }) {
  return request('/bookings', {
    method: 'POST',
    body: { tierId, quantity },
  });
}

export function getMyBookings() {
  return request('/bookings');
}

export function getBooking(reference) {
  return request(`/bookings/${encodeURIComponent(reference)}`);
}

export function pay(reference, paymentToken) {
  return request(`/bookings/${encodeURIComponent(reference)}/pay`, {
    method: 'POST',
    body: { paymentToken },
  });
}

export function cancelBooking(reference) {
  return request(`/bookings/${encodeURIComponent(reference)}/cancel`, {
    method: 'POST',
  });
}

// Organizer event management
export function getMyEvents() {
  return request('/organizer/events');
}
export function createEvent(details) {
  return request('/events', {
    method: 'POST',
    body: details,
  });
}

export function addTier(eventId, details) {
  return request(`/events/${encodeURIComponent(eventId)}/tiers`, {
    method: 'POST',
    body: details,
  });
}

export function publishEvent(eventId) {
  return request(`/events/${encodeURIComponent(eventId)}/publish`, {
    method: 'POST',
  });
}

export function unpublishEvent(eventId) {
  return request(`/events/${encodeURIComponent(eventId)}/unpublish`, {
    method: 'POST',
  });
}


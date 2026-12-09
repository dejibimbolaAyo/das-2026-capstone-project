import { clearSession, getToken, saveSession } from './session.js';

export class ApiError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

async function request(path, { method = 'GET', body, authenticated = true } = {}) {
  const headers = { accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (authenticated && getToken()) headers.authorization = `Bearer ${getToken()}`;

  let response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('NETWORK_ERROR', 'The server could not be reached. Please try again.');
  }

  let result;
  try {
    result = await response.json();
  } catch {
    throw new ApiError('INVALID_RESPONSE', 'The server returned an unreadable response.', response.status);
  }

  if (!response.ok) {
    const error = result?.error;
    if (response.status === 401 && authenticated) clearSession();
    throw new ApiError(
      typeof error?.code === 'string' ? error.code : 'REQUEST_FAILED',
      typeof error?.message === 'string' ? error.message : 'The request could not be completed.',
      response.status,
    );
  }
  return result;
}

export function listEvents(filters = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== null && value !== '') {
      query.set(key === 'sortBy' ? 'sort' : key, String(value));
    }
  }
  const suffix = query.size ? `?${query}` : '';
  return request(`/api/events${suffix}`, { authenticated: false });
}

export function getEvent(id) {
  return request(`/api/events/${encodeURIComponent(id)}`, { authenticated: false });
}

export function createBooking(tierId, quantity) {
  return request('/api/bookings', { method: 'POST', body: { tierId, quantity } });
}

export function pay(bookingReference, token) {
  return request(`/api/bookings/${encodeURIComponent(bookingReference)}/pay`, {
    method: 'POST',
    body: { paymentToken: token },
  });
}

export async function signup({ email, password, role = 'attendee' }) {
  const session = await request('/api/auth/signup', {
    method: 'POST',
    body: { email, password, role },
    authenticated: false,
  });
  saveSession(session);
  return session;
}

export async function login({ email, password }) {
  const session = await request('/api/auth/login', {
    method: 'POST',
    body: { email, password },
    authenticated: false,
  });
  saveSession(session);
  return session;
}

export function getCurrentUser() {
  return request('/api/auth/me');
}

export function listMyBookings() {
  return request('/api/bookings');
}

export function getTicketCode(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/ticket`);
}

export function checkInTicket(code, eventId) {
  return request('/api/checkin', { method: 'POST', body: { code, eventId } });
}

export function cancelBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/cancel`, { method: 'POST' });
}

export function previewCancellation(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/refund-preview`);
}

export function joinWaitlist(tierId, quantity = 1) {
  return request('/api/waitlist', { method: 'POST', body: { tierId, quantity } });
}

export function listMyWaitlist() {
  return request('/api/waitlist');
}

export function acceptWaitlistOffer(entryId) {
  return request(`/api/waitlist/${encodeURIComponent(entryId)}/accept`, { method: 'POST' });
}

export function listOrganizerEvents() {
  return request('/api/organizer/events');
}

export function createEvent(event) {
  return request('/api/events', { method: 'POST', body: event });
}

export function addTier(eventId, tier) {
  return request(`/api/events/${encodeURIComponent(eventId)}/tiers`, { method: 'POST', body: tier });
}

export function publishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/publish`, { method: 'POST' });
}

// The API seam. The only file that knows URLs, headers and the token.
// Build 9: every request carries "Authorization: Bearer <token>" when someone is logged in.

import { clearSession, loadSession, SESSION_EXPIRED } from './session.js';
import {
  listEvents as listMockEvents,
  getEvent as getMockEvent,
  createBooking as createMockBooking,
  pay as payMockBooking,
} from '../../../public/js/api.js';

const HOLD_SECONDS = 10 * 60; // the server does not send holdUntil, so we work it out

async function request(path, { method = 'GET', body } = {}) {
  const token = loadSession()?.token;
  let response;
  try {
    response = await fetch(path, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw Object.assign(new Error('Cannot reach the server. Is it running?'), { status: 0, code: 'NETWORK' });
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    // an empty or non-JSON body: handled below
  }

  if (!response.ok) {
    const { code = 'ERROR', message = 'Something went wrong' } = data?.error ?? {};
    // A token that the server no longer accepts (expired, forged, secret changed):
    // forget it and tell the app, so it can show the login page.
    if (response.status === 401 && code === 'UNAUTHENTICATED' && token) {
      clearSession();
      window.dispatchEvent(new Event(SESSION_EXPIRED));
    }
    throw Object.assign(new Error(message), { status: response.status, code });
  }
  return data;
}

function withHold(booking) {
  const created = new Date(booking.createdAt ?? Date.now()).getTime();
  return { ...booking, holdUntil: booking.holdUntil ?? new Date(created + HOLD_SECONDS * 1000).toISOString() };
}

// ---- accounts ----

// POST /api/auth/signup -> { token, user }
export function signup({ name, email, password, role }) {
  return request('/api/auth/signup', { method: 'POST', body: { name, email, password, role } });
}

// POST /api/auth/login -> { token, user }
export function login({ email, password }) {
  return request('/api/auth/login', { method: 'POST', body: { email, password } });
}

// GET /api/auth/me -> the user the token belongs to
export function me() {
  return request('/api/auth/me');
}

// ---- events (Build 6 mock data) ----

export async function listEvents({ q = '', city = '', maxPriceCents, onlyAvailable = false, sort = 'date' } = {}) {
  const result = await listMockEvents({ q, city, maxPriceCents, onlyAvailable, sort });
  return {
    events: result.events,
    total: result.events.length,
    limit: result.events.length,
    offset: 0,
  };
}

export function getEvent(id) {
  return getMockEvent(id);
}

// ---- attendee ----

export function createBooking({ tierId, quantity }) {
  return createMockBooking({ tierId, quantity });
}

export function pay(reference, paymentToken) {
  return payMockBooking(reference, paymentToken);
}

// GET /api/bookings -> { bookings: [...] }, newest first, only the caller's own
export function listMyBookings() {
  return request('/api/bookings');
}

// ---- organizer ----

// GET /api/my/events -> { events: [...] }, drafts included
export function listMyEvents() {
  return request('/api/my/events');
}

export function createEvent({ title, city, venue, startsAt }) {
  return request('/api/events', { method: 'POST', body: { title, city, venue, startsAt } });
}

export function addTier(eventId, { name, priceCents, capacity }) {
  return request(`/api/events/${encodeURIComponent(eventId)}/tiers`, { method: 'POST', body: { name, priceCents, capacity } });
}

export function publishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/publish`, { method: 'POST' });
}

export function unpublishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/unpublish`, { method: 'POST' });
}

// The API seam. Pages call only these functions and never call fetch.
// Every request carries "Authorization: Bearer <token>" when someone is logged in.

import { clearSession, loadSession } from './session.js';

const HOLD_SECONDS = 10 * 60; // the server does not send holdUntil, so we work it out

let base = '';
let onSessionExpired = () => {};

// Tests point this at a server on another port. In the browser it stays ''.
export function setApiBase(url) {
  base = url;
}
export function setSessionExpiredHandler(handler) {
  onSessionExpired = handler;
}

async function request(path, { method = 'GET', body } = {}) {
  const token = loadSession()?.token;
  let response;
  try {
    response = await fetch(base + path, {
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
    // A token the server no longer accepts (expired, edited, secret changed):
    // forget it, and let the page send the person to the login screen.
    if (response.status === 401 && code === 'UNAUTHENTICATED' && token) {
      clearSession();
      onSessionExpired();
    }
    throw Object.assign(new Error(message), { status: response.status, code });
  }
  return data;
}

const enc = encodeURIComponent;

function withHold(booking) {
  const created = new Date(booking.createdAt ?? Date.now()).getTime();
  return { ...booking, holdUntil: booking.holdUntil ?? new Date(created + HOLD_SECONDS * 1000).toISOString() };
}

// ---- accounts ----
export const signup = ({ name, email, password, role }) =>
  request('/api/auth/signup', { method: 'POST', body: { name, email, password, role } }); // -> { token, user }
export const login = ({ email, password }) =>
  request('/api/auth/login', { method: 'POST', body: { email, password } }); // -> { token, user }

// ---- events (everyone) ----
// GET /api/events -> { events, total, limit, offset }. One page at a time.
export function listEvents({ q = '', city = '', maxPriceCents, onlyAvailable = false, sort = 'date', limit = 12, offset = 0 } = {}) {
  const params = new URLSearchParams();
  if (q.trim()) params.set('q', q.trim());
  if (city.trim()) params.set('city', city.trim());
  if (Number.isFinite(maxPriceCents)) params.set('maxPriceCents', String(maxPriceCents));
  if (onlyAvailable) params.set('onlyAvailable', 'true');
  params.set('sort', sort);
  params.set('limit', String(limit));
  params.set('offset', String(offset));
  return request(`/api/events?${params}`);
}
export const getEvent = (id) => request(`/api/events/${enc(id)}`);

// ---- attendee ----
export async function createBooking({ tierId, quantity }) {
  return withHold(await request('/api/bookings', { method: 'POST', body: { tierId, quantity } }));
}
export async function getBooking(reference) {
  return withHold(await request(`/api/bookings/${enc(reference)}`));
}
export async function pay(reference, paymentToken) {
  return withHold(await request(`/api/bookings/${enc(reference)}/pay`, { method: 'POST', body: { paymentToken } }));
}
export async function listMyBookings() {
  const { bookings } = await request('/api/bookings');
  return bookings.map(withHold);
}
export const refundPreview = (reference) => request(`/api/bookings/${enc(reference)}/refund-preview`);
export const cancelBooking = (reference) => request(`/api/bookings/${enc(reference)}/cancel`, { method: 'POST' });
export const getTicket = (reference) => request(`/api/bookings/${enc(reference)}/ticket`); // -> { reference, code }

// ---- waitlist ----
export const joinWaitlist = (tierId, quantity = 1) =>
  request(`/api/tiers/${enc(tierId)}/waitlist`, { method: 'POST', body: { quantity } });
export async function listMyWaitlist() {
  return (await request('/api/my/waitlist')).entries;
}
export const acceptOffer = (entryId) => request(`/api/waitlist/${enc(entryId)}/accept`, { method: 'POST' }); // -> a pending booking

// ---- organizer ----
export async function listMyEvents() {
  return (await request('/api/my/events')).events;
}
export const createEvent = ({ title, city, venue, startsAt }) =>
  request('/api/events', { method: 'POST', body: { title, city, venue, startsAt } });
export const addTier = (eventId, { name, priceCents, capacity }) =>
  request(`/api/events/${enc(eventId)}/tiers`, { method: 'POST', body: { name, priceCents, capacity } });
export const updateEvent = (eventId, changes) =>
  request(`/api/events/${enc(eventId)}`, { method: 'PATCH', body: changes });
export const updateTier = (eventId, tierId, changes) =>
  request(`/api/events/${enc(eventId)}/tiers/${enc(tierId)}`, { method: 'PATCH', body: changes });
export const listEventBookings = (eventId, { limit = 20, offset = 0 } = {}) =>
  request(`/api/events/${enc(eventId)}/bookings?limit=${limit}&offset=${offset}`);
export const publishEvent = (eventId) => request(`/api/events/${enc(eventId)}/publish`, { method: 'POST' });
export const unpublishEvent = (eventId) => request(`/api/events/${enc(eventId)}/unpublish`, { method: 'POST' });
export const assignStaff = (eventId, email) =>
  request(`/api/events/${enc(eventId)}/staff`, { method: 'POST', body: { email } });

// ---- staff ----
export async function listStaffEvents() {
  return (await request('/api/my/staff-events')).events;
}
// -> { reference, quantity, tierName, checkedInAt }, or an error whose code says why:
// INVALID_TICKET, WRONG_EVENT, ALREADY_USED, TICKET_VOID.
export const checkin = (eventId, code) => request('/api/checkin', { method: 'POST', body: { eventId, code } });

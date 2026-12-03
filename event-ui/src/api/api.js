// The API seam. The only file that knows URLs, headers and the token.
// Build 9: every request carries "Authorization: Bearer <token>" when someone is logged in.

// The API seam. The only file that knows URLs, headers and the token.

import { clearSession, loadSession, SESSION_EXPIRED } from './session.js';

// Sends HTTP requests to the backend API.
// Automatically attaches the logged-in user's token when available.
async function request(path, { method = 'GET', body } = {}) {
  const token = loadSession()?.token;
  let response;

  try {
    response = await fetch(path, {
      method,
      headers: {
        // Protected routes require a Bearer token.
        ...(token ? { authorization: `Bearer ${token}` } : {}),

        // Only set the JSON content type when a request has a body.
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },

      // Convert JavaScript objects into JSON before sending them.
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    // Handle network errors, such as when the backend is unavailable.
    throw Object.assign(
      new Error('Cannot reach the server. Is it running?'),
      { status: 0, code: 'NETWORK' },
    );
  }

  let data = null;

  try {
    // Parse the backend response as JSON.
    data = await response.json();
  } catch {
    // An empty or non-JSON response is handled below.
  }

  // Handle unsuccessful HTTP responses consistently.
  if (!response.ok) {
    const { code = 'ERROR', message = 'Something went wrong' } =
      data?.error ?? {};

    // If the server rejects the saved token, clear the session
    // and notify the application so it can redirect to login.
    if (response.status === 401 && code === 'UNAUTHENTICATED' && token) {
      clearSession();
      window.dispatchEvent(new Event(SESSION_EXPIRED));
    }

    // Preserve the HTTP status and error code for the UI.
    throw Object.assign(new Error(message), {
      status: response.status,
      code,
    });
  }

  // Return the parsed response data to the calling function.
  return data;
}

// ---- accounts ----

// Register a new user account.
// POST /api/auth/signup
// Sends the user's name, email, password and selected role.
export function signup({ name, email, password, role }) {
  return request('/api/auth/signup', {
    method: 'POST',
    body: { name, email, password, role },
  });
}

// Authenticate an existing user.
// POST /api/auth/login
// Returns the authentication token and user information.
export function login({ email, password }) {
  return request('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
}

// Retrieve the currently authenticated user's information.
// GET /api/auth/me
export function me() {
  return request('/api/auth/me');
}

// ---- public events ----

// Retrieve published events from the backend.
// Supports searching, filtering, sorting and pagination.
export function listEvents({
  q = '',
  city = '',
  maxPriceCents,
  onlyAvailable = false,
  sort = 'date',
  limit = 20,
  offset = 0,
} = {}) {
  // URLSearchParams safely encodes query parameters.
  const params = new URLSearchParams();

  // Add optional search and filter parameters.
  if (q) params.set('q', q);
  if (city) params.set('city', city);

  if (maxPriceCents !== undefined && maxPriceCents !== '') {
    params.set('maxPriceCents', String(maxPriceCents));
  }

  if (onlyAvailable) params.set('onlyAvailable', 'true');

  // Pagination and sorting parameters.
  params.set('sort', sort);
  params.set('limit', String(limit));
  params.set('offset', String(offset));

  // GET /api/events
  return request(`/api/events?${params.toString()}`);
}

// Retrieve a single event using its ID.
// GET /api/events/:id
export function getEvent(id) {
  // Encode the ID to keep the URL safe.
  return request(`/api/events/${encodeURIComponent(id)}`);
}

// ---- attendee ----

// Reserve tickets for an event.
// POST /api/bookings
// The backend checks availability and reserves the requested seats.
export function createBooking({ tierId, quantity }) {
  return request('/api/bookings', {
    method: 'POST',
    body: { tierId, quantity },
  });
}

// Process payment for an existing booking.
// POST /api/bookings/:reference/pay
// The payment token is handled by the backend payment gateway.
export function pay(reference, paymentToken) {
  return request(
    `/api/bookings/${encodeURIComponent(reference)}/pay`,
    {
      method: 'POST',
      body: { paymentToken },
    },
  );
}

// Cancel a pending booking.
// POST /api/bookings/:reference/cancel
// The backend checks ownership and releases the reserved seats.
export function cancelBooking(reference) {
  return request(
    `/api/bookings/${encodeURIComponent(reference)}/cancel`,
    { method: 'POST' },
  );
}

// Retrieve the authenticated attendee's bookings.
// GET /api/bookings
// The backend returns only bookings belonging to the current user.
export function listMyBookings() {
  return request('/api/bookings');
}

// ---- organizer ----

// Retrieve events created by the authenticated organizer.
// GET /api/my/events
// Includes the organizer's draft and published events.
export function listMyEvents() {
  return request('/api/my/events');
}

// Create a new event.
// POST /api/events
// The backend associates the event with the authenticated organizer.
export function createEvent({ title, city, venue, startsAt }) {
  return request('/api/events', {
    method: 'POST',
    body: { title, city, venue, startsAt },
  });
}

// Add a ticket tier to an existing event.
// POST /api/events/:id/tiers
// Each tier has a name, price and ticket capacity.
export function addTier(eventId, { name, priceCents, capacity }) {
  return request(
    `/api/events/${encodeURIComponent(eventId)}/tiers`,
    {
      method: 'POST',
      body: { name, priceCents, capacity },
    },
  );
}

// Publish an event so attendees can discover and book tickets.
// POST /api/events/:id/publish
export function publishEvent(eventId) {
  return request(
    `/api/events/${encodeURIComponent(eventId)}/publish`,
    { method: 'POST' },
  );
}

// Unpublish an event so it is no longer publicly available.
// POST /api/events/:id/unpublish
export function unpublishEvent(eventId) {
  return request(
    `/api/events/${encodeURIComponent(eventId)}/unpublish`,
    { method: 'POST' },
  );
}

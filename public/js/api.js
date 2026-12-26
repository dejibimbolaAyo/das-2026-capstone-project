const TOKEN_KEY = 'eventide-token';
let fallbackToken;

export class ApiError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

export function getToken() {
  if (typeof globalThis.sessionStorage !== 'undefined') {
    return globalThis.sessionStorage.getItem(TOKEN_KEY);
  }
  return fallbackToken ?? null;
}

export function setToken(token) {
  if (typeof token !== 'string' || token.length === 0) {
    throw new TypeError('A non-empty token is required');
  }
  if (typeof globalThis.sessionStorage !== 'undefined') {
    globalThis.sessionStorage.setItem(TOKEN_KEY, token);
  } else {
    fallbackToken = token;
  }
}

export function clearToken() {
  if (typeof globalThis.sessionStorage !== 'undefined') {
    globalThis.sessionStorage.removeItem(TOKEN_KEY);
  } else {
    fallbackToken = undefined;
  }
}

async function request(path, { method = 'GET', body, authenticated = true } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = authenticated ? getToken() : null;
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let payload;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      throw new ApiError('INVALID_RESPONSE', 'The server returned an invalid response');
    }
  }

  if (!response.ok) {
    const apiError = payload?.error;
    throw new ApiError(
      typeof apiError?.code === 'string' ? apiError.code : 'REQUEST_FAILED',
      typeof apiError?.message === 'string' ? apiError.message : 'The request could not be completed',
    );
  }
  return payload;
}

export function signUp(email, password, role = 'attendee') {
  return request('/api/auth/signup', {
    method: 'POST',
    body: { email, password, role },
    authenticated: false,
  });
}

export function logIn(email, password) {
  return request('/api/auth/login', {
    method: 'POST',
    body: { email, password },
    authenticated: false,
  });
}

export function getMe() {
  return request('/api/auth/me');
}

export function listEvents(criteria = {}, sortBy = 'date') {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(criteria)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  if (sortBy) params.set('sort', sortBy);
  const query = params.toString();
  return request(`/api/events${query ? `?${query}` : ''}`, { authenticated: false });
}

export function getEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}`, { authenticated: false });
}

export function createBooking(tierId, quantity) {
  return request('/api/bookings', {
    method: 'POST',
    body: { tierId, quantity },
  });
}

export function pay(reference, payment) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/pay`, {
    method: 'POST',
    body: payment,
  });
}

export function listMyBookings() {
  return request('/api/bookings');
}

export function previewRefund(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/refund`);
}

export function cancelBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/cancel`, {
    method: 'POST',
  });
}

export function checkInTicket(code, eventId) {
  return request('/api/checkin', {
    method: 'POST',
    body: { code, eventId },
  });
}

export function joinWaitlist(tierId, quantity = 1) {
  return request('/api/waitlist', {
    method: 'POST',
    body: { tierId, quantity },
  });
}

export function listWaitlistOffers() {
  return request('/api/waitlist/offers');
}

export function acceptWaitlistOffer(offerId) {
  return request(`/api/waitlist/offers/${encodeURIComponent(offerId)}/accept`, {
    method: 'POST',
  });
}

export function createEvent(details) {
  return request('/api/events', { method: 'POST', body: details });
}

export function addTier(eventId, details) {
  return request(`/api/events/${encodeURIComponent(eventId)}/tiers`, {
    method: 'POST',
    body: details,
  });
}

export function publishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/publish`, { method: 'POST', body: {} });
}

export function listMyEvents() {
  return request('/api/events/mine');
}

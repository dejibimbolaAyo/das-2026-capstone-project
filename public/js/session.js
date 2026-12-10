// Who is logged in. The token and the user are kept in localStorage, so a reload
// keeps you logged in. The server checks the token on every request; this file
// only remembers it. Hiding a link here is politeness, not security.

const KEY = 'ticketing.session';

export function loadSession() {
  try {
    const session = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? 'null');
    return session && typeof session.token === 'string' && session.user ? session : null;
  } catch {
    return null;
  }
}

export function saveSession(session) {
  globalThis.localStorage?.setItem(KEY, JSON.stringify({ token: session.token, user: session.user }));
}

export function clearSession() {
  globalThis.localStorage?.removeItem(KEY);
}

// Where to go after login. Only a path on THIS site is allowed, so a crafted link
// cannot send someone to another website (an "open redirect").
export function safeNext(value) {
  return typeof value === 'string' && /^\/(?![/\\])/.test(value) ? value : null;
}

export function homeFor(role) {
  return { organizer: '/organizer', staff: '/checkin' }[role] ?? '/';
}

const SESSION_KEY = 'event-ticketing-session';

function readSession() {
  try {
    const value = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null');
    return value && typeof value.token === 'string' && value.user ? value : null;
  } catch {
    return null;
  }
}

export function getToken() {
  return readSession()?.token;
}

export function getUser() {
  return readSession()?.user;
}

export function saveSession(session) {
  if (
    !session ||
    typeof session.token !== 'string' ||
    !session.user ||
    typeof session.user.email !== 'string' ||
    typeof session.user.role !== 'string'
  ) {
    throw new TypeError('The server returned an invalid session.');
  }
  localStorage.setItem(SESSION_KEY, JSON.stringify({
    token: session.token,
    user: { id: session.user.id, email: session.user.email, role: session.user.role },
  }));
}

export function clearSession() {
  localStorage.removeItem(SESSION_KEY);
}

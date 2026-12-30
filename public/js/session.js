const TOKEN_KEY = 'ticketing_token';
const USER_KEY = 'ticketing_user';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function getUser() {
  const value = localStorage.getItem(USER_KEY);
  if (!value) return null;

  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export function saveSession({ token, user }) {
  if (!token || !user) {
    throw new Error('A valid login session is required');
  }

  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function isLoggedIn() {
  return Boolean(getToken());
}

export function requireRole(role) {
  const user = getUser();

  if (!getToken() || !user) {
    window.location.href = '/login';
    return false;
  }

  if (user.role !== role) {
    window.location.href = '/';
    return false;
  }

  return true;
}

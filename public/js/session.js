const SESSION_KEY = 'ticketing_session';

// Save the token and public user details for this browser tab.
export function saveSession(data) {
  if (!data?.token || !data?.user) {
    throw new Error('Invalid login response');
  }

  sessionStorage.setItem(SESSION_KEY, JSON.stringify({
    token: data.token,
    user: data.user,
  }));
}

export function getSession() {
  try {
    return JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
  } catch {
    return null;
  }
}

export function getToken() {
  return getSession()?.token ?? null;
}

export function getUser() {
  return getSession()?.user ?? null;
}

export function clearSession() {
  sessionStorage.removeItem(SESSION_KEY);
}

export function isLoggedIn() {
  return Boolean(getToken());
}
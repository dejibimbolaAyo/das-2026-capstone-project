
const SESSION_KEY = 'ticketing_session';

function getStorage() {
  return typeof localStorage !== 'undefined' ? localStorage : null;
}

export function saveSession(session) {
  getStorage()?.setItem(SESSION_KEY, JSON.stringify(session));
}

export function getSession() {
  const storage = getStorage();
  if (!storage) return null;

  const savedSession = storage.getItem(SESSION_KEY);
  if (!savedSession) return null;

  try {
    return JSON.parse(savedSession);
  } catch {
    storage.removeItem(SESSION_KEY);
    return null;
  }
}

export function getToken() {
  return getSession()?.token ?? null;
}

export function getUser() {
  return getSession()?.user ?? null;
}

export function logout() {
  getStorage()?.removeItem(SESSION_KEY);
  window.location.href = './index.html';
}

export function requireAuth(role) {
  const user = getUser();

  if (!user) {
    window.location.href = './login.html';
    return false;
  }

  if (role && user.role !== role) {
    window.location.href = './index.html';
    return false;
  }

  return true;
}

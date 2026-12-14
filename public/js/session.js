
const TOKEN_KEY = 'ticketing_token';
const USER_KEY = 'ticketing_user';

// Save the token and public account details after login.
export function saveSession({ token, user }) {
  if (!token || !user) {
    throw new Error('A token and user are required.');
  }

  sessionStorage.setItem(TOKEN_KEY, token);
  sessionStorage.setItem(USER_KEY, JSON.stringify(user));
}

// Retrieve the saved token.
export function getToken() {
  return sessionStorage.getItem(TOKEN_KEY);
}

// Retrieve the saved public user details.
export function getUser() {
  const saved = sessionStorage.getItem(USER_KEY);

  if (!saved) return null;

  try {
    return JSON.parse(saved);
  } catch {
    return null;
  }
}

// Check whether a user is logged in.
export function isLoggedIn() {
  return Boolean(getToken());
}

// Clear the session when the user logs out.
export function clearSession() {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);
}

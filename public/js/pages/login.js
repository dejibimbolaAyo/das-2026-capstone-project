
import * as api from '../api.js';
import { saveSession, isLoggedIn } from '../session.js';

const signupForm = document.querySelector('#signup-form');
const loginForm = document.querySelector('#login-form');

const signupMessage = document.querySelector('#signup-message');
const loginMessage = document.querySelector('#login-message');

function redirectUser(user) {
  if (user.role === 'organizer') {
    location.href = '/organizer.html';
  } else if (user.role === 'attendee') {
    location.href = '/tickets.html';
  } else {
    location.href = '/';
  }
}

if (isLoggedIn()) {
  // An existing session can still be replaced by signing in again.
  // Keep both forms available.
}

signupForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  signupMessage.textContent = '';

  const button = signupForm.querySelector('button');
  button.disabled = true;

  const formData = new FormData(signupForm);

  const details = {
    name: formData.get('name').trim(),
    email: formData.get('email').trim(),
    password: formData.get('password'),
    role: formData.get('role'),
  };

  try {
    const result = await api.signup(details);

    saveSession({
      token: result.token,
      user: result.user,
    });

    redirectUser(result.user);
  } catch (error) {
    signupMessage.textContent = error.message;
    button.disabled = false;
  }
});

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  loginMessage.textContent = '';

  const button = loginForm.querySelector('button');
  button.disabled = true;

  const formData = new FormData(loginForm);

  const credentials = {
    email: formData.get('email').trim(),
    password: formData.get('password'),
  };

  try {
    const result = await api.login(credentials);

    saveSession({
      token: result.token,
      user: result.user,
    });

    redirectUser(result.user);
  } catch (error) {
    loginMessage.textContent = error.message;
    button.disabled = false;
  }
});

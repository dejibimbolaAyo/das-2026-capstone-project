import * as api from '../api.js';
import { saveSession, getToken, getUser } from '../session.js';

const loginForm = document.querySelector('#login-form');
const signupForm = document.querySelector('#signup-form');

const loginButton = document.querySelector('#login-button');
const signupButton = document.querySelector('#signup-button');

const loginMessage = document.querySelector('#login-message');
const signupMessage = document.querySelector('#signup-message');

const params = new URLSearchParams(location.search);
const requestedNext = params.get('next');

function getDestination(user) {
  if (
    requestedNext &&
    requestedNext.startsWith('/') &&
    !requestedNext.startsWith('//')
  ) {
    return requestedNext;
  }

  return user.role === 'organizer' ? '/organizer' : '/tickets';
}

function showMessage(element, message) {
  element.textContent = message;
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  showMessage(loginMessage, '');
  loginButton.disabled = true;
  loginButton.textContent = 'Logging in...';

  const formData = new FormData(loginForm);

  try {
    const result = await api.login({
      email: formData.get('email'),
      password: formData.get('password'),
    });

    saveSession(result);
    location.assign(getDestination(result.user));
  } catch (error) {
    showMessage(loginMessage, error.message);
    loginButton.disabled = false;
    loginButton.textContent = 'Log in';
  }
});

signupForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  showMessage(signupMessage, '');
  signupButton.disabled = true;
  signupButton.textContent = 'Creating account...';

  const formData = new FormData(signupForm);

  try {
    const result = await api.signup({
      name: formData.get('name'),
      email: formData.get('email'),
      password: formData.get('password'),
      role: formData.get('role'),
    });

    saveSession(result);
    location.assign(getDestination(result.user));
  } catch (error) {
    showMessage(signupMessage, error.message);
    signupButton.disabled = false;
    signupButton.textContent = 'Create account';
  }
});

// If a valid session is already present, send the user to their dashboard.
if (getToken() && getUser()) {
  location.replace(getDestination(getUser()));
}

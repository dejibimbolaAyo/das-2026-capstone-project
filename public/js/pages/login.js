import { login, signup } from '../api.js';
import { getUser } from '../session.js';

const app = document.querySelector('#app');
const status = app.querySelector('[role="status"]');
const loginForm = app.querySelector('#login-form');
const signupForm = app.querySelector('#signup-form');

function destination(role) {
  if (role === 'organizer') return '/organizer.html';
  if (role === 'attendee') return '/tickets.html';
  if (role === 'staff') return '/checkin.html';
  return '/';
}

function setBusy(form, busy) {
  for (const control of form.querySelectorAll('input, select, button')) control.disabled = busy;
  app.setAttribute('aria-busy', String(busy));
}

const currentUser = getUser();
if (currentUser) {
  window.location.replace(destination(currentUser.role));
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  status.textContent = 'Signing in...';
  setBusy(loginForm, true);
  const form = new FormData(loginForm);
  try {
    const result = await login({ email: form.get('email'), password: form.get('password') });
    status.textContent = 'Signed in. Opening your account...';
    window.location.assign(destination(result.user.role));
  } catch (error) {
    status.textContent = error.code === 'INVALID_CREDENTIALS'
      ? 'Email or password is incorrect.'
      : error.code === 'VALIDATION'
        ? 'Enter a valid email address and password.'
        : 'Sign in failed. Please try again.';
  } finally {
    setBusy(loginForm, false);
  }
});

signupForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  status.textContent = 'Creating your account...';
  setBusy(signupForm, true);
  const form = new FormData(signupForm);
  try {
    const result = await signup({
      email: form.get('email'),
      password: form.get('password'),
      role: form.get('role'),
    });
    status.textContent = 'Account created. Opening your account...';
    window.location.assign(destination(result.user.role));
  } catch (error) {
    console.error('SIGNUP ERROR:', error);
  } finally {
    setBusy(signupForm, false);
  }
});

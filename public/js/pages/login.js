
import { login, signup } from '../api.js';
import { saveSession } from '../session.js';

const loginForm = document.querySelector('#login-form');
const signupForm = document.querySelector('#signup-form');
const message = document.querySelector('#auth-message');

function showMessage(text) {
  message.textContent = text;
}

function goToDashboard(user) {
  if (user.role === 'organizer') {
    window.location.href = './organizer.html';
  } else if (user.role === 'attendee') {
    window.location.href = './tickets.html';
  } else {
    window.location.href = './index.html';
  }
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  showMessage('Signing in...');

  try {
    const result = await login({
      email: document.querySelector('#login-email').value,
      password: document.querySelector('#login-password').value,
    });

    saveSession(result);
    goToDashboard(result.user);
  } catch (error) {
    showMessage(error.message);
  }
});

signupForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  showMessage('Creating your account...');

  try {
    const result = await signup({
      email: document.querySelector('#signup-email').value,
      password: document.querySelector('#signup-password').value,
      role: document.querySelector('#signup-role').value,
    });

    saveSession(result);
    goToDashboard(result.user);
  } catch (error) {
    showMessage(error.message);
  }
});

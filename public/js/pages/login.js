import { login } from '../api.js';
import { saveSession } from '../session.js';

const form = document.querySelector('#login-form');
const message = document.querySelector('#form-message');

form.addEventListener('submit', async (event) => {
  event.preventDefault();

  const email = form.elements.email.value.trim();
  const password = form.elements.password.value;

  message.textContent = 'Logging in...';

  try {
    const result = await login({ email, password });

    saveSession(result);

    message.textContent = 'Login successful!';

    window.location.href = '/';
  } catch (error) {
    message.textContent = error.message;
  }
});
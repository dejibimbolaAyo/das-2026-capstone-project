import { signup } from '../api.js';
import { saveSession } from '../session.js';

const form = document.querySelector('#signup-form');
const message = document.querySelector('#form-message');

form.addEventListener('submit', async (event) => {
  event.preventDefault();

  const details = {
    name: form.elements.name.value.trim(),
    email: form.elements.email.value.trim(),
    password: form.elements.password.value,
    role: form.elements.role.value,
  };

  message.textContent = 'Creating your account...';

  try {
    const result = await signup(details);

    saveSession(result);

    message.textContent = 'Account created successfully!';

    window.location.href = '/';
  } catch (error) {
    message.textContent = error.message;
  }
});
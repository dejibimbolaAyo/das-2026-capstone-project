
import { getToken } from '../session.js';

const form = document.querySelector('#checkin-form');
const eventInput = document.querySelector('#event-id');
const tokenInput = document.querySelector('#ticket-token');
const message = document.querySelector('#checkin-message');
const button = document.querySelector('#checkin-button');

if (!getToken()) {
  window.location.href = './login.html';
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();

  const eventId = eventInput.value.trim();
  const token = tokenInput.value.trim();

  if (!eventId || !token) {
    message.textContent = 'Enter both the event ID and ticket code.';
    return;
  }

  button.disabled = true;
  message.textContent = 'Verifying ticket...';

  try {
    const response = await fetch('/api/checkin', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${getToken()}`,
      },
      body: JSON.stringify({ eventId, token }),
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error?.message ?? 'Check-in failed.');
    }

    message.textContent =
      `${result.message} Reference: ${result.reference}`;

    tokenInput.value = '';
  } catch (error) {
    message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

import { listMyEvents, checkInTicket } from '../api.js';
import { el } from '../ui.js';
import { renderNavigation } from '../nav.js';

renderNavigation();

const form = document.querySelector('#checkin-form');
const eventSelect = document.querySelector('#event');
const codeInput = document.querySelector('#code');
const result = document.querySelector('#result');

async function loadEvents() {
  try {
    const { events = [] } = await listMyEvents();
    if (events.length === 0) {
      result.textContent = 'You have no events yet.';
      return;
    }
    eventSelect.append(...events.map((event) => el('option', { value: event.id, text: event.title })));
  } catch (error) {
    result.textContent = error.message || 'Unable to load your events. Log in as an organizer.';
  }
}

form.addEventListener('submit', async (submitEvent) => {
  submitEvent.preventDefault();
  result.textContent = 'Checking...';
  try {
    const admitted = await checkInTicket({ eventId: eventSelect.value, code: codeInput.value.trim() });
    result.textContent = `Admitted: booking ${admitted.reference}, ${admitted.quantity} ticket(s).`;
    codeInput.value = '';
    codeInput.focus();
  } catch (error) {
    result.textContent = `Rejected: ${error.message}`;
  }
});

loadEvents();
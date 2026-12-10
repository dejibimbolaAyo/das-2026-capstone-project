import * as api from '../api.js';
import { requireRole } from '../nav.js';
import { el, clear, formatDate, message } from '../ui.js';

const form = document.querySelector('#scan-form');
const status = document.querySelector('#status');

// The server decides whether to admit. This only words the answer for the door.
const REJECTIONS = {
  INVALID_TICKET: 'Not a valid ticket. The code was edited or made up. Do not admit.',
  WRONG_EVENT: 'This ticket is for a different event. Do not admit.',
};

function buildForm(events) {
  const select = el(
    'select',
    { id: 'event', name: 'event', required: true },
    events.map((event) => el('option', { value: event.id, text: `${event.title} · ${formatDate(event.startsAt)}` })),
  );
  const code = el('textarea', { id: 'code', name: 'code', rows: 3, required: true, autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false' });
  const button = el('button', { type: 'submit', class: 'primary', text: 'Check in' });
  const result = el('p', { role: 'status', class: 'result', text: '' });

  form.append(
    el('div', { class: 'field' }, [el('label', { for: 'event', text: 'Event' }), select]),
    el('div', { class: 'field' }, [
      el('label', { for: 'code', text: 'Ticket code' }),
      code,
      el('p', { class: 'meta', text: 'Paste the text read from the QR code.' }),
    ]),
    button,
    result,
  );

  form.addEventListener('submit', async (submitEvent) => {
    submitEvent.preventDefault();
    button.disabled = true;
    result.className = 'result';
    result.textContent = '';
    try {
      const admitted = await api.checkin(select.value, code.value.trim());
      result.className = 'result ok';
      result.textContent = `Admitted: booking ${admitted.reference}, ${admitted.quantity} × ${admitted.tierName}.`;
      code.value = '';
    } catch (error) {
      result.className = 'result bad';
      // ALREADY_USED and TICKET_VOID messages from the server say when / why.
      const text = REJECTIONS[error.code] ?? error.message;
      // "already scanned at 2026-12-10T03:10:33.039Z" -> the same moment in local time.
      result.textContent = text.replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/, (iso) => formatDate(iso));
    }
    button.disabled = false;
    code.focus();
  });
}

async function load() {
  try {
    const events = await api.listStaffEvents();
    if (events.length === 0) {
      status.textContent = 'You are not assigned to any event yet. An organizer can assign you from their events page, using your email.';
      return;
    }
    status.textContent = '';
    buildForm(events);
  } catch (error) {
    status.textContent = `Could not load your events. ${error.message}`;
  }
}

if (requireRole('staff')) load();

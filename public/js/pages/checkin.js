import { checkInTicket, listEvents } from '../api.js';
import { currentUser } from '../session.js';
import { el } from '../ui.js';

const app = document.querySelector('#app');

async function loadPage() {
  try {
    const user = await currentUser();
    if (!user) {
      app.replaceChildren(
        el('h1', {}, 'Sign in to check in tickets'),
        el('a', { className: 'button', href: '/login.html' }, 'Sign in'),
      );
      return;
    }
    if (user.role !== 'staff') {
      app.replaceChildren(
        el('h1', {}, 'Staff access required'),
        el('p', { className: 'error-message', role: 'alert' },
          'Only staff accounts can check in tickets.'),
      );
      return;
    }

    const events = await listEvents();
    const eventSelect = el('select', {
      id: 'checkin-event',
      required: true,
      'aria-label': 'Event',
    }, events.map((event) => el('option', { value: event.id }, event.title)));
    const code = el('textarea', {
      id: 'checkin-code',
      className: 'ticket-code',
      rows: 4,
      required: true,
      'aria-label': 'Signed ticket code',
      placeholder: 'Paste the signed ticket code',
    });
    const feedback = el('p', { className: 'form-feedback', role: 'status' });
    const submit = el('button', { className: 'button', type: 'submit' }, 'Check in');
    const form = el('form', { className: 'account-form checkin-form' }, [
      el('h1', {}, 'Staff check-in'),
      el('div', { className: 'field' }, [
        el('label', { htmlFor: 'checkin-event' }, 'Event'),
        eventSelect,
      ]),
      el('div', { className: 'field ticket-code-field' }, [
        el('label', { htmlFor: 'checkin-code' }, 'Signed ticket code'),
        code,
      ]),
      submit,
      feedback,
    ]);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      feedback.textContent = '';
      feedback.className = 'form-feedback';
      submit.disabled = true;
      try {
        const result = await checkInTicket(code.value.trim(), eventSelect.value);
        feedback.textContent = `Checked in ${result.bookingReference} at ${result.checkedInAt}.`;
        code.value = '';
      } catch (error) {
        feedback.textContent = error.message;
        feedback.className = 'form-feedback error-message';
      } finally {
        submit.disabled = false;
      }
    });
    app.replaceChildren(form);
  } catch (error) {
    app.replaceChildren(
      el('h1', {}, 'Check-in unavailable'),
      el('p', { className: 'error-message', role: 'alert' }, error.message),
    );
  }
}

loadPage();

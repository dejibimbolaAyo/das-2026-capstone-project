import * as api from '../api.js';
import { requireRole } from '../nav.js';
import { el, clear, field, message, formatMoney, formatDate, parseNairaToCents } from '../ui.js';

const newEventForm = document.querySelector('#new-event');
const eventsList = document.querySelector('#events');
const status = document.querySelector('#status');

// Wraps a form so it shows busy state and the error text in one place.
function handle(form, error, button, work) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.textContent = '';
    button.disabled = true;
    try {
      await work(new FormData(form));
    } catch (failure) {
      error.textContent = failure.message;
    }
    button.disabled = false;
  });
}

// ---- new event ----

function buildNewEventForm() {
  const error = message('error');
  const button = el('button', { type: 'submit', class: 'primary', text: 'Create draft' });
  newEventForm.append(
    el('h2', { id: 'new-event-title', text: 'New event' }),
    el('div', { class: 'form-grid' }, [
      field('title', 'Event name', { type: 'text', required: true }),
      field('city', 'City', { type: 'text', required: true }),
      field('venue', 'Venue', { type: 'text' }),
      field('startsAt', 'Date and time', { type: 'datetime-local', required: true }),
    ]),
    button,
    error,
  );
  newEventForm.setAttribute('aria-labelledby', 'new-event-title');
  handle(newEventForm, error, button, async (data) => {
    // <input type="datetime-local"> gives local time with no zone. The API wants an exact instant.
    await api.createEvent({
      title: data.get('title'),
      city: data.get('city'),
      venue: data.get('venue'),
      startsAt: new Date(data.get('startsAt')).toISOString(),
    });
    newEventForm.reset();
    load();
  });
}

// ---- one event ----

function tierForm(event) {
  const error = message('error');
  const button = el('button', { type: 'submit', text: 'Add tier' });
  const form = el('form', { class: 'inline-form', 'aria-label': `Add a ticket tier to ${event.title}` }, [
    field(`tier-name-${event.id}`, 'Tier name', { type: 'text', required: true }),
    field(`tier-price-${event.id}`, 'Price (₦)', { type: 'text', inputmode: 'decimal', required: true }),
    field(`tier-seats-${event.id}`, 'Seats', { type: 'number', min: 1, required: true }),
    button,
    error,
  ]);
  handle(form, error, button, async (data) => {
    const priceCents = parseNairaToCents(data.get(`tier-price-${event.id}`));
    if (priceCents === null) throw new Error('Price must be a number like 2500 or 2500.50');
    await api.addTier(event.id, {
      name: data.get(`tier-name-${event.id}`),
      priceCents,
      capacity: Number(data.get(`tier-seats-${event.id}`)),
    });
    load();
  });
  return form;
}

function staffForm(event) {
  const error = message('error');
  const done = message('status');
  const button = el('button', { type: 'submit', text: 'Assign staff' });
  const form = el('form', { class: 'inline-form', 'aria-label': `Assign door staff to ${event.title}` }, [
    field(`staff-email-${event.id}`, 'Door staff email', { type: 'email', required: true }),
    button,
    error,
    done,
  ]);
  handle(form, error, button, async (data) => {
    done.textContent = '';
    const email = data.get(`staff-email-${event.id}`);
    await api.assignStaff(event.id, email);
    done.textContent = `${email} can now scan tickets for this event.`;
    form.reset();
  });
  return form;
}

function eventItem(event) {
  const published = event.status === 'published';
  const error = message('error');
  const toggle = el('button', {
    type: 'button',
    class: published ? '' : 'primary',
    text: published ? 'Unpublish' : 'Publish',
    onclick: async () => {
      error.textContent = '';
      try {
        await (published ? api.unpublishEvent(event.id) : api.publishEvent(event.id));
        load();
      } catch (failure) {
        error.textContent = failure.message;
      }
    },
  });
  return el('li', { class: 'card' }, [
    el('div', { class: 'row' }, [
      el('h2', { text: event.title }),
      el('span', { class: `badge badge-${event.status}`, text: event.status }),
    ]),
    el('p', { class: 'meta', text: `${event.venue}, ${event.city} · ${formatDate(event.startsAt)}` }),
    event.tiers.length === 0
      ? el('p', { class: 'notice', text: 'No tiers yet. Add one before you can publish.' })
      : el('ul', { class: 'plain' }, event.tiers.map((t) => el('li', { text: `${t.name} · ${formatMoney(t.priceCents)} · ${t.sold}/${t.capacity} sold` }))),
    tierForm(event),
    staffForm(event),
    el('div', { class: 'actions' }, [toggle]),
    error,
  ]);
}

async function load() {
  try {
    const events = await api.listMyEvents();
    clear(eventsList);
    status.textContent = events.length === 0 ? 'You have no events yet. Create your first one above.' : '';
    eventsList.append(...events.map(eventItem));
  } catch (error) {
    status.textContent = `Could not load your events. ${error.message}`;
  }
}

if (requireRole('organizer')) {
  buildNewEventForm();
  load();
}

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
      field('title', 'Event name', { type: 'text', required: true, maxlength: 120 }),
      field('city', 'City', { type: 'text', required: true, maxlength: 80 }),
      field('venue', 'Venue', { type: 'text', maxlength: 120 }),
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

// ---- editing ----

// The API stores an exact instant; <input type="datetime-local"> wants local time.
function toLocalInput(iso) {
  const date = new Date(iso);
  const pad = (number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// 250000 -> "2500", 250050 -> "2500.50". Whole cents in, text out.
function centsToNaira(cents) {
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
}

function editEventForm(event) {
  const error = message('error');
  const button = el('button', { type: 'submit', class: 'primary', text: 'Save changes' });
  const form = el('form', { class: 'inline-form', 'aria-label': `Edit ${event.title}` }, [
    field(`edit-title-${event.id}`, 'Event name', { type: 'text', required: true, maxlength: 120, value: event.title }),
    field(`edit-city-${event.id}`, 'City', { type: 'text', required: true, maxlength: 80, value: event.city }),
    field(`edit-venue-${event.id}`, 'Venue', { type: 'text', maxlength: 120, value: event.venue }),
    field(`edit-starts-${event.id}`, 'Date and time', { type: 'datetime-local', required: true, value: toLocalInput(event.startsAt) }),
    button,
    error,
  ]);
  handle(form, error, button, async (data) => {
    await api.updateEvent(event.id, {
      title: data.get(`edit-title-${event.id}`),
      city: data.get(`edit-city-${event.id}`),
      venue: data.get(`edit-venue-${event.id}`),
      startsAt: new Date(data.get(`edit-starts-${event.id}`)).toISOString(),
    });
    load();
  });
  return form;
}

function editTierForm(event, tier) {
  const error = message('error');
  const button = el('button', { type: 'submit', text: 'Save tier' });
  const id = `${event.id}-${tier.id}`;
  const form = el('form', { class: 'inline-form', 'aria-label': `Edit the ${tier.name} tier` }, [
    field(`edit-tier-name-${id}`, 'Tier name', { type: 'text', required: true, maxlength: 60, value: tier.name }),
    field(`edit-tier-price-${id}`, 'Price (₦)', { type: 'text', inputmode: 'decimal', required: true, value: centsToNaira(tier.priceCents) }),
    // Never below what is already sold or held: the server enforces it too.
    field(`edit-tier-seats-${id}`, `Seats (${tier.sold} sold)`, { type: 'number', min: Math.max(1, tier.sold), required: true, value: tier.capacity }),
    button,
    error,
  ]);
  handle(form, error, button, async (data) => {
    const priceCents = parseNairaToCents(data.get(`edit-tier-price-${id}`));
    if (priceCents === null) throw new Error('Price must be a number like 2500 or 2500.50');
    await api.updateTier(event.id, tier.id, {
      name: data.get(`edit-tier-name-${id}`),
      priceCents,
      capacity: Number(data.get(`edit-tier-seats-${id}`)),
    });
    load();
  });
  return form;
}

// ---- bookings for one event ----

const PAGE = 20;

function bookingsPanel(event) {
  const body = el('tbody');
  const summary = el('p', { class: 'meta' });
  const status = message('status');
  const more = el('button', { type: 'button', text: 'Show more', hidden: true });
  let offset = 0;
  let loaded = false;

  async function loadPage() {
    status.textContent = 'Loading…';
    try {
      const page = await api.listEventBookings(event.id, { limit: PAGE, offset });
      for (const booking of page.bookings) {
        body.append(
          el('tr', {}, [
            el('td', { text: booking.attendeeName || 'Unknown' }),
            el('td', { text: booking.reference }),
            el('td', { text: booking.tierName }),
            el('td', { text: String(booking.quantity) }),
            el('td', { text: formatMoney(booking.amountCents) }),
            el('td', { text: booking.status.replace('_', ' ') }),
          ]),
        );
      }
      offset += page.bookings.length;
      more.hidden = offset >= page.total;
      summary.textContent = `${page.summary.ticketsSold} tickets sold · ${formatMoney(page.summary.revenueCents)} · ${page.summary.checkedIn} checked in`;
      status.textContent = page.total === 0 ? 'No bookings yet.' : `Showing ${offset} of ${page.total}`;
    } catch (failure) {
      status.textContent = `Could not load bookings. ${failure.message}`;
    }
  }

  more.addEventListener('click', loadPage);
  return el('details', { class: 'disclosure', ontoggle: (toggled) => {
    if (toggled.target.open && !loaded) {
      loaded = true;
      loadPage();
    }
  } }, [
    el('summary', { text: 'Bookings' }),
    summary,
    el('div', { class: 'table-wrap' }, [
      el('table', { class: 'data-table' }, [
        el('caption', { class: 'sr-only', text: `Bookings for ${event.title}` }),
        el('thead', {}, [el('tr', {}, ['Attendee', 'Reference', 'Tier', 'Qty', 'Amount', 'Status'].map((heading) => el('th', { scope: 'col', text: heading })))]),
        body,
      ]),
    ]),
    status,
    more,
  ]);
}

// ---- one event ----

function tierForm(event) {
  const error = message('error');
  const button = el('button', { type: 'submit', text: 'Add tier' });
  const form = el('form', { class: 'inline-form', 'aria-label': `Add a ticket tier to ${event.title}` }, [
    field(`tier-name-${event.id}`, 'Tier name', { type: 'text', required: true, maxlength: 60 }),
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
      : el('ul', { class: 'plain' }, event.tiers.map((t) => el('li', {}, [
          el('span', { text: `${t.name} · ${formatMoney(t.priceCents)} · ${t.sold}/${t.capacity} sold` }),
          el('details', { class: 'disclosure' }, [el('summary', { text: `Edit ${t.name}` }), editTierForm(event, t)]),
        ]))),
    el('details', { class: 'disclosure' }, [el('summary', { text: 'Edit event details' }), editEventForm(event)]),
    tierForm(event),
    staffForm(event),
    bookingsPanel(event),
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

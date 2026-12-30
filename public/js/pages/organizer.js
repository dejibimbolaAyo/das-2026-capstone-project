import * as api from '../api.js';
import { requireRole } from '../session.js';
import { el, clear, formatMoney, formatDate } from '../ui.js';

const eventForm = document.querySelector('#event-form');
const eventMessage = document.querySelector('#event-message');
const createButton = document.querySelector('#create-event-button');
const status = document.querySelector('#status');
const eventList = document.querySelector('#my-events');

if (requireRole('organizer')) {
  loadEvents();
}

eventForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  if (!requireRole('organizer')) return;

  const formData = new FormData(eventForm);

  eventMessage.textContent = '';
  createButton.disabled = true;
  createButton.textContent = 'Creating...';

  try {
    const startsAt = new Date(formData.get('startsAt')).toISOString();

    await api.createEvent({
      title: formData.get('title').trim(),
      city: formData.get('city').trim(),
      venue: formData.get('venue').trim(),
      startsAt,
    });

    eventForm.reset();
    eventMessage.textContent = 'Event created successfully. Add its ticket tier below.';
    await loadEvents();
  } catch (error) {
    eventMessage.textContent = error.message;
  } finally {
    createButton.disabled = false;
    createButton.textContent = 'Create event';
  }
});

async function loadEvents() {
  status.textContent = 'Loading your events...';
  clear(eventList);

  try {
    const result = await api.getMyEvents();
    const events = result.events ?? [];

    if (events.length === 0) {
      status.textContent = 'You have not created any events yet.';
      return;
    }

    status.textContent = `${events.length} event(s) found.`;

    for (const event of events) {
      eventList.append(createEventCard(event));
    }
  } catch (error) {
    status.textContent = `Could not load events: ${error.message}`;
  }
}

function createEventCard(event) {
  const card = el('li', { class: 'tier' });

  const details = el('div', { class: 'tier-info' }, [
    el('h2', { text: event.title }),
    el('p', { class: 'meta', text: `${event.city} · ${event.venue}` }),
    el('p', { class: 'meta', text: formatDate(event.startsAt) }),
    el('p', { text: `Status: ${event.status}` }),
    el('p', { text: `Tickets: ${event.tierCount ?? event.tiers.length}` }),
  ]);

  const tierList = el('ul', { class: 'tier-list' });

  for (const tier of event.tiers ?? []) {
    tierList.append(
      el('li', { class: 'tier' }, [
        el('h3', { text: tier.name }),
        el('p', { text: formatMoney(tier.priceCents) }),
        el('p', { class: 'meta', text: `${tier.seatsLeft} seats remaining` }),
      ]),
    );
  }

  card.append(details, tierList);

  if (event.status === 'draft') {
    card.append(createTierForm(event));
    card.append(createPublishButton(event));
  } else {
    card.append(
      el('p', {}, [
        el('a', {
          href: `/event?id=${encodeURIComponent(event.id)}`,
          text: 'View published event',
        }),
      ]),
      createUnpublishButton(event),
    );
  }

  return card;
}

function createTierForm(event) {
  const form = el('form', { class: 'tier-form' });
  const message = el('p', { role: 'alert', class: 'error', text: '' });

  const name = el('input', {
    name: 'name',
    placeholder: 'Ticket tier name',
    required: true,
  });

  const price = el('input', {
    name: 'price',
    type: 'number',
    min: 0,
    step: 0.01,
    placeholder: 'Price in naira',
    required: true,
  });

  const capacity = el('input', {
    name: 'capacity',
    type: 'number',
    min: 1,
    step: 1,
    placeholder: 'Ticket capacity',
    required: true,
  });

  const button = el('button', {
    type: 'submit',
    class: 'primary',
    text: 'Add ticket tier',
  });

  form.append(
    el('label', { text: 'Tier name' }),
    name,
    el('label', { text: 'Price (₦)' }),
    price,
    el('label', { text: 'Capacity' }),
    capacity,
    button,
    message,
  );

  form.addEventListener('submit', async (submitEvent) => {
    submitEvent.preventDefault();

    if (!requireRole('organizer')) return;

    const priceValue = Number(price.value);

    if (!Number.isFinite(priceValue) || priceValue < 0) {
      message.textContent = 'Enter a valid ticket price.';
      return;
    }

    button.disabled = true;
    button.textContent = 'Adding...';
    message.textContent = '';

    try {
      await api.addTier(event.id, {
        name: name.value.trim(),
        priceCents: Math.round(priceValue * 100),
        capacity: Number(capacity.value),
      });

      await loadEvents();
    } catch (error) {
      message.textContent = error.message;
      button.disabled = false;
      button.textContent = 'Add ticket tier';
    }
  });

  return form;
}

function createPublishButton(event) {
  const button = el('button', {
    type: 'button',
    class: 'primary',
    text: 'Publish event',
  });

  button.addEventListener('click', async () => {
    if (!requireRole('organizer')) return;

    button.disabled = true;
    button.textContent = 'Publishing...';

    try {
      await api.publishEvent(event.id);
      await loadEvents();
    } catch (error) {
      status.textContent = `Could not publish event: ${error.message}`;
      button.disabled = false;
      button.textContent = 'Publish event';
    }
  });

  return button;
}

function createUnpublishButton(event) {
  const button = el('button', {
    type: 'button',
    text: 'Unpublish event',
  });

  button.addEventListener('click', async () => {
    if (!requireRole('organizer')) return;

    button.disabled = true;
    button.textContent = 'Unpublishing...';

    try {
      await api.unpublishEvent(event.id);
      await loadEvents();
    } catch (error) {
      status.textContent = `Could not unpublish event: ${error.message}`;
      button.disabled = false;
      button.textContent = 'Unpublish event';
    }
  });

  return button;
}

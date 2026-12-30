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
  createButton.textContent = 'Creating event...';

  try {
    const startsAt = new Date(formData.get('startsAt')).toISOString();

    await api.createEvent({
      title: formData.get('title').trim(),
      city: formData.get('city').trim(),
      venue: formData.get('venue').trim(),
      startsAt,
    });

    eventForm.reset();
    eventMessage.textContent = 'Event created successfully. Add its ticket tiers below.';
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
      status.textContent = 'You have not created any events yet. Create your first event above.';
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
  const card = el('li', { class: 'organizer-event-card' });

  const heading = el('div', { class: 'organizer-event-card-heading' }, [
    el('div', { class: 'organizer-event-card-title' }, [
      el('p', { class: 'organizer-card-kicker', text: 'YOUR EVENT / SPIDGE EVENTS' }),
      el('h3', { text: event.title }),
    ]),
    el('span', {
      class: `organizer-event-status organizer-status-${event.status}`,
      text: event.status.toUpperCase(),
    }),
  ]);

  const facts = el('div', { class: 'organizer-event-facts' }, [
    el('div', {}, [
      el('span', { text: 'LOCATION' }),
      el('strong', { text: `${event.city}${event.venue ? ` · ${event.venue}` : ''}` }),
    ]),
    el('div', {}, [
      el('span', { text: 'DATE & TIME' }),
      el('strong', { text: formatDate(event.startsAt) }),
    ]),
    el('div', {}, [
      el('span', { text: 'TICKET TIERS' }),
      el('strong', { text: String(event.tierCount ?? (event.tiers ?? []).length) }),
    ]),
  ]);

  const ticketHeading = el('div', { class: 'organizer-ticket-heading' }, [
    el('h4', { text: 'Ticket categories' }),
    el('span', { text: `${(event.tiers ?? []).length} TIER(S)` }),
  ]);

  const tierList = el('ul', { class: 'organizer-tier-list' });

  for (const tier of event.tiers ?? []) {
    tierList.append(
      el('li', { class: 'organizer-tier-card' }, [
        el('div', { class: 'organizer-tier-top' }, [
          el('h5', { text: tier.name }),
          el('span', { text: formatMoney(tier.priceCents) }),
        ]),
        el('p', {
          class: 'organizer-tier-seats',
          text: `${tier.seatsLeft} seats remaining`,
        }),
      ]),
    );
  }

  if ((event.tiers ?? []).length === 0) {
    tierList.append(
      el('li', {
        class: 'organizer-no-tiers',
        text: 'No ticket categories yet. Add your first ticket tier below.',
      }),
    );
  }

  card.append(heading, facts, ticketHeading, tierList);

  if (event.status === 'draft') {
    card.append(createTierForm(event));
    card.append(createPublishButton(event));
  } else {
    card.append(
      el('a', {
        class: 'organizer-view-link',
        href: `/event?id=${encodeURIComponent(event.id)}`,
        text: 'View published event ↗',
      }),
      createUnpublishButton(event),
    );
  }

  return card;
}

function createTierForm(event) {
  const form = el('form', { class: 'organizer-tier-form' });
  const message = el('p', { role: 'alert', class: 'error', text: '' });

  const heading = el('div', { class: 'organizer-tier-form-heading' }, [
    el('h4', { text: 'Add a ticket category' }),
    el('p', { text: 'Set the ticket name, actual selling price and available quantity.' }),
  ]);

  const name = el('input', {
    name: 'name',
    placeholder: 'e.g. Regular, VIP, Early Bird',
    required: true,
  });

  const price = el('input', {
    name: 'price',
    type: 'number',
    min: 0,
    step: 0.01,
    placeholder: 'e.g. 5000',
    required: true,
  });

  const capacity = el('input', {
    name: 'capacity',
    type: 'number',
    min: 1,
    step: 1,
    placeholder: 'e.g. 100',
    required: true,
  });

  const button = el('button', {
    type: 'submit',
    class: 'primary organizer-tier-button',
    text: 'Add ticket tier ↗',
  });

  form.append(
    heading,
    el('div', { class: 'organizer-tier-fields' }, [
      el('div', { class: 'field' }, [
        el('label', { text: 'Ticket name' }),
        name,
      ]),
      el('div', { class: 'field' }, [
        el('label', { text: 'Selling price (₦)' }),
        price,
        el('small', { text: 'Enter the actual naira amount. Example: 5000 = ₦5,000.' }),
      ]),
      el('div', { class: 'field' }, [
        el('label', { text: 'Available tickets' }),
        capacity,
      ]),
    ]),
    button,
    message,
  );

  form.addEventListener('submit', async (submitEvent) => {
    submitEvent.preventDefault();

    if (!requireRole('organizer')) return;

    const priceValue = Number(price.value);
    const capacityValue = Number(capacity.value);

    if (!Number.isFinite(priceValue) || priceValue < 0) {
      message.textContent = 'Enter a valid ticket price.';
      return;
    }

    if (!Number.isSafeInteger(Math.round(priceValue * 100))) {
      message.textContent = 'The ticket price is too large.';
      return;
    }

    if (!Number.isSafeInteger(capacityValue) || capacityValue < 1) {
      message.textContent = 'Enter a valid ticket capacity.';
      return;
    }

    button.disabled = true;
    button.textContent = 'Adding ticket...';
    message.textContent = '';

    try {
      await api.addTier(event.id, {
        name: name.value.trim(),
        priceCents: Math.round(priceValue * 100),
        capacity: capacityValue,
      });

      await loadEvents();
    } catch (error) {
      message.textContent = error.message;
      button.disabled = false;
      button.textContent = 'Add ticket tier ↗';
    }
  });

  return form;
}

function createPublishButton(event) {
  const button = el('button', {
    type: 'button',
    class: 'primary organizer-publish-button',
    text: 'Publish event ↗',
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
      button.textContent = 'Publish event ↗';
    }
  });

  return button;
}

function createUnpublishButton(event) {
  const button = el('button', {
    type: 'button',
    class: 'organizer-unpublish-button',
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

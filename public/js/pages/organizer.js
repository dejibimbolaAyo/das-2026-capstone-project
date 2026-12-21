
import * as api from '../api.js';
import { getUser, clearSession } from '../session.js';
import { el, clear, formatMoney, formatDate } from '../ui.js';

const user = getUser();

const eventForm = document.querySelector('#event-form');
const tierForm = document.querySelector('#tier-form');

const eventMessage = document.querySelector('#event-message');
const tierMessage = document.querySelector('#tier-message');
const status = document.querySelector('#status');

const eventList = document.querySelector('#my-events');
const eventSelect = document.querySelector('#tier-event');

let myEvents = [];

function showPageError(message) {
  clear(eventList);
  status.textContent = message;
}

function logout() {
  clearSession();
  location.href = '/login.html';
}

document.querySelector('#logout').addEventListener('click', logout);

if (!user || user.role !== 'organizer') {
  clear(document.querySelector('main'));
  document.querySelector('main').append(
    el('h1', { text: 'Organizer access required' }),
    el('p', {
      text: 'Please sign in with an organizer account.',
    }),
    el('a', { href: '/login.html', text: 'Go to login' }),
  );
} else {
  document.querySelector('#welcome').textContent =
    `Welcome, ${user.name}. Manage your events below.`;

  await loadEvents();
}

function updateEventOptions() {
  clear(eventSelect);

  eventSelect.append(
    el('option', {
      value: '',
      text: 'Select an event',
    }),
  );

  for (const event of myEvents) {
    eventSelect.append(
      el('option', {
        value: event.id,
        text: event.title,
      }),
    );
  }
}

async function loadEvents() {
  status.textContent = 'Loading your events...';
  clear(eventList);

  try {
    const result = await api.getMyEvents();

    myEvents = result.events || [];

    updateEventOptions();
    renderEvents();

    status.textContent = myEvents.length
      ? `${myEvents.length} event(s) found.`
      : 'You have not created any events yet.';
  } catch (error) {
    showPageError(error.message);
  }
}

function renderEvents() {
  clear(eventList);

  for (const event of myEvents) {
    const publishButton = el('button', {
      type: 'button',
      class: 'primary',
      text: event.status === 'published' ? 'Unpublish' : 'Publish',
    });

    publishButton.addEventListener('click', async () => {
      publishButton.disabled = true;

      try {
        if (event.status === 'published') {
          await api.unpublishEvent(event.id);
        } else {
          await api.publishEvent(event.id);
        }

        await loadEvents();
      } catch (error) {
        status.textContent = error.message;
        publishButton.disabled = false;
      }
    });

    const tierSummary = event.tiers?.length
      ? event.tiers.map((tier) =>
          `${tier.name}: ${formatMoney(tier.priceCents)} (${tier.seatsLeft} seats left)`,
        ).join(' · ')
      : `${event.tierCount ?? 0} ticket tier(s)`;

    eventList.append(
      el('li', { class: 'card' }, [
        el('h2', { text: event.title }),
        el('p', {
          class: 'meta',
          text: `${event.city} · ${event.venue}`,
        }),
        el('p', {
          class: 'meta',
          text: formatDate(event.startsAt),
        }),
        el('p', {
          class: 'meta',
          text: `Status: ${event.status}`,
        }),
        el('p', {
          class: 'meta',
          text: tierSummary,
        }),
        publishButton,
      ]),
    );
  }
}

eventForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  eventMessage.textContent = '';

  const button = eventForm.querySelector('button');
  button.disabled = true;

  const data = new FormData(eventForm);
  const localDate = data.get('startsAt');

  const details = {
    title: data.get('title').trim(),
    city: data.get('city').trim(),
    venue: data.get('venue').trim(),
    startsAt: new Date(localDate).toISOString(),
  };

  try {
    const result = await api.createEvent(details);

    eventMessage.textContent =
      `Event "${result.title}" created successfully.`;

    eventForm.reset();
    await loadEvents();
  } catch (error) {
    eventMessage.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

tierForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  tierMessage.textContent = '';

  const button = tierForm.querySelector('button');
  button.disabled = true;

  const data = new FormData(tierForm);

  const eventId = data.get('eventId');
  const price = Number(data.get('price'));
  const capacity = Number(data.get('capacity'));

  if (!Number.isFinite(price) || price < 0 || !Number.isInteger(capacity) || capacity < 1) {
    tierMessage.textContent = 'Enter a valid price and ticket capacity.';
    button.disabled = false;
    return;
  }

  const tier = {
    name: data.get('name').trim(),
    priceCents: Math.round(price * 100),
    capacity,
  };

  try {
    await api.addTier(eventId, tier);

    tierMessage.textContent = 'Ticket tier added successfully.';
    tierForm.reset();

    await loadEvents();
  } catch (error) {
    tierMessage.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

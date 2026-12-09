import { listEvents } from '../api.js';
import { el, formatPrice } from '../ui.js';

const app = document.querySelector('#app');
const searchInput = el('input', {
  id: 'event-search',
  name: 'q',
  type: 'search',
  autocomplete: 'off',
  placeholder: 'Search event or venue',
});
const cityInput = el('input', {
  id: 'event-city',
  name: 'city',
  type: 'search',
  autocomplete: 'off',
  placeholder: 'Any city',
});
const maxPriceInput = el('input', {
  id: 'event-max-price',
  name: 'maxPriceCents',
  type: 'number',
  min: '0',
  step: '1',
  inputMode: 'numeric',
  placeholder: 'e.g. 500000',
});
const sortSelect = el(
  'select',
  { id: 'event-sort', name: 'sortBy' },
  el('option', { value: 'date' }, 'Date'),
  el('option', { value: 'price' }, 'Price'),
  el('option', { value: 'availability' }, 'Seats available'),
);
const resultsMessage = el('p', { className: 'notice', role: 'status', 'aria-live': 'polite' });
const eventList = el('section', {
  className: 'event-grid',
  'aria-label': 'Published events',
});

function displayDate(value) {
  return new Intl.DateTimeFormat('en-NG', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function eventCard(event) {
  const price = event.minPriceCents === 0
    ? 'Free'
    : event.minPriceCents === null
      ? 'Price unavailable'
      : formatPrice(event.minPriceCents);

  return el(
    'article',
    { className: 'event-card' },
    el('h2', {}, event.title),
    el('p', { className: 'muted' }, `${event.city} · ${event.venue}`),
    el('p', {}, displayDate(event.startsAt)),
    el('p', { className: 'price-value' }, price),
    el('p', {}, `${event.seatsLeft} seats left`),
    el('a', { className: 'card-link', href: `/event.html?id=${encodeURIComponent(event.id)}` }, 'View event'),
  );
}

async function loadEvents() {
  const requestId = Number(app.dataset.requestId ?? 0) + 1;
  app.dataset.requestId = String(requestId);
  app.setAttribute('aria-busy', 'true');
  resultsMessage.textContent = 'Loading events...';
  eventList.replaceChildren();

  const maxPriceCents = maxPriceInput.value === '' ? undefined : Number(maxPriceInput.value);
  try {
    const result = await listEvents({
      q: searchInput.value,
      city: cityInput.value,
      maxPriceCents,
      sortBy: sortSelect.value,
    });
    if (requestId !== Number(app.dataset.requestId)) return;

    if (result.events.length === 0) {
      resultsMessage.textContent = 'No events match those filters.';
      eventList.replaceChildren(el('p', { className: 'empty-state' }, 'Try changing your search or filters.'));
    } else {
      resultsMessage.textContent = `${result.events.length} event${result.events.length === 1 ? '' : 's'} found.`;
      eventList.replaceChildren(...result.events.map(eventCard));
    }
  } catch (error) {
    if (requestId !== Number(app.dataset.requestId)) return;
    resultsMessage.textContent = error?.code === 'VALIDATION'
      ? 'Enter a whole-number maximum price in cents.'
      : 'Events could not be loaded. Please try again.';
    eventList.replaceChildren();
  } finally {
    if (requestId === Number(app.dataset.requestId)) app.setAttribute('aria-busy', 'false');
  }
}

const filters = el(
  'form',
  {
    className: 'filter-panel',
    onSubmit: (event) => event.preventDefault(),
  },
  el('div', { className: 'field' }, el('label', { htmlFor: 'event-search' }, 'Search events'), searchInput),
  el('div', { className: 'field' }, el('label', { htmlFor: 'event-city' }, 'City'), cityInput),
  el(
    'div',
    { className: 'field' },
    el('label', { htmlFor: 'event-max-price' }, 'Maximum price (cents / kobo)'),
    maxPriceInput,
  ),
  el('div', { className: 'field' }, el('label', { htmlFor: 'event-sort' }, 'Sort by'), sortSelect),
);

app.replaceChildren(
  el(
    'section',
    {},
    el('h1', { className: 'page-heading' }, 'Find your next event'),
    el('p', { className: 'lead' }, 'Browse upcoming events and choose the tickets that suit you.'),
    filters,
    resultsMessage,
    eventList,
  ),
);
app.setAttribute('aria-busy', 'false');

searchInput.addEventListener('input', loadEvents);
cityInput.addEventListener('input', loadEvents);
maxPriceInput.addEventListener('input', loadEvents);
sortSelect.addEventListener('change', loadEvents);
loadEvents();

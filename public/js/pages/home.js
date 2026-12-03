
import * as api from '../api.js';
import { el, clear, formatMoney, formatDate } from '../ui.js';

// Get the main elements from the homepage.
const form = document.querySelector('#filters');
const list = document.querySelector('#events');
const status = document.querySelector('#status');
const citySelect = document.querySelector('#city');

// Read the form values and convert them into API filter parameters.
function readFilters() {
  const data = new FormData(form);
  const maxNaira = data.get('maxPrice');

  // Validate the price before converting naira to whole kobo.
  let maxPriceCents;

  if (maxNaira !== '') {
    const naira = Number(maxNaira);

    if (!Number.isSafeInteger(naira) || naira < 0) {
      throw new Error('Maximum price must be a non-negative whole number.');
    }

    maxPriceCents = naira * 100;
  }

  return {
    q: data.get('q'),
    city: data.get('city'),
    from: data.get('from'),
    to: data.get('to'),
    sort: data.get('sort'),
    maxPriceCents,
  };
}

// Build one event card for display on the homepage.
function card(event) {
  const prices = event.tiers.map((tier) => tier.priceCents);
  const left = event.tiers.reduce(
    (sum, tier) => sum + tier.seatsLeft,
    0
  );

  // Avoid displaying an invalid price when an event has no ticket tiers.
  const priceText = prices.length > 0
    ? `From ${formatMoney(Math.min(...prices))}`
    : 'Ticket price unavailable';

  return el('li', { class: 'card' }, [
    el('h2', {}, [
      el('a', {
        href: `/event?id=${encodeURIComponent(event.id)}`,
        text: event.title,
      }),
    ]),
    el('p', {
      class: 'meta',
      text: `${event.city} · ${event.venue}`,
    }),
    el('p', {
      class: 'meta',
      text: formatDate(event.startsAt),
    }),
    el('p', {
      class: 'price',
      text: priceText,
    }),
    left === 0
      ? el('p', {
          class: 'badge badge-soldout',
          text: 'Sold out',
        })
      : el('p', {
          class: 'meta',
          text: `${left} seats left`,
        }),
  ]);
}

// Load events using the filters currently selected by the user.
async function load() {
  status.textContent = 'Loading events…';
  clear(list);

  try {
    const { events } = await api.listEvents(readFilters());

    if (events.length === 0) {
      status.textContent = 'No events match. Try changing the filters.';
      return;
    }

    status.textContent = `${events.length} event(s) found`;
    list.append(...events.map(card));
  } catch (error) {
    status.textContent = `Could not load events: ${error.message}`;
  }
}

// Populate the city dropdown using the available events.
async function fillCities() {
  const { events } = await api.listEvents();

  const cities = [...new Set(events.map((event) => event.city))].sort();

  citySelect.append(
    ...cities.map((city) =>
      el('option', {
        value: city,
        text: city,
      })
    )
  );
}

// Prevent the browser's default form submission and apply filters.
form.addEventListener('submit', (event) => {
  event.preventDefault();
  load();
});

// Reload events immediately when these filter values change.
for (const id of ['city', 'sort', 'from', 'to']) {
  document.querySelector(`#${id}`).addEventListener('change', load);
}

// Initialise the homepage.
await fillCities();
load();

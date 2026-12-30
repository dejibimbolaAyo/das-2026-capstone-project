import * as api from '../api.js';
import { el, clear, formatMoney, formatDate } from '../ui.js';

const form = document.querySelector('#filters');
const list = document.querySelector('#events');
const status = document.querySelector('#status');
const citySelect = document.querySelector('#city');

function readFilters() {
  const data = new FormData(form);
  const maxNaira = data.get('maxPrice');

  return {
    q: data.get('q'),
    city: data.get('city'),
    sort: data.get('sort'),
    maxPriceCents:
      maxNaira === '' ? undefined : Math.round(Number(maxNaira) * 100),
  };
}

function card(event) {
  const priceText =
    event.minPriceCents === null
      ? 'Price not available'
      : `From ${formatMoney(event.minPriceCents)}`;

  const artwork = el('div', { class: 'event-art' }, [
    el('span', { text: 'SPIDGE EXPERIENCES' }),
  ]);

  const title = el('h2', {}, [
    el('a', {
      href: `/event?id=${encodeURIComponent(event.id)}`,
      text: event.title,
    }),
  ]);

  const footer = el('div', { class: 'card-footer' }, [
    el('span', {
      text: event.seatsLeft <= 0 ? 'No tickets left' : `${event.seatsLeft} seats available`,
    }),
    el('a', {
      class: 'card-action',
      href: `/event?id=${encodeURIComponent(event.id)}`,
      text: 'View event ↗',
    }),
  ]);

  return el('li', { class: 'card' }, [
    artwork,
    title,
    el('p', { class: 'meta', text: `⌖  ${event.city} · ${event.venue}` }),
    el('p', { class: 'meta', text: `◷  ${formatDate(event.startsAt)}` }),
    el('p', { class: 'price', text: priceText }),
    el('p', { class: 'meta', text: `${event.tierCount} ticket tier(s)` }),
    event.seatsLeft <= 0
      ? el('span', { class: 'badge badge-soldout', text: 'Sold out' })
      : el('span', { class: 'badge', text: 'Available' }),
    footer,
  ]);
}

async function load() {
  status.textContent = 'Finding events for you...';
  clear(list);

  try {
    const { events } = await api.listEvents(readFilters());

    if (!events || events.length === 0) {
      status.textContent = 'No events match your search yet. Try changing the filters.';
      return;
    }

    status.textContent = `${events.length} event${events.length === 1 ? '' : 's'} found`;
    list.append(...events.map(card));
  } catch (error) {
    status.textContent = `Could not load events: ${error.message}`;
  }
}

async function fillCities() {
  try {
    const { events } = await api.listEvents();
    const cities = [
      ...new Set(events.map((event) => event.city).filter(Boolean)),
    ].sort();

    citySelect.append(
      ...cities.map((city) => el('option', { value: city, text: city })),
    );
  } catch (error) {
    console.error('Could not load cities:', error);
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  load();
});

for (const id of ['city', 'sort']) {
  document.querySelector(`#${id}`).addEventListener('change', load);
}

await fillCities();
await load();

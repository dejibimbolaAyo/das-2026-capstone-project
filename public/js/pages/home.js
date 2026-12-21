
import * as api from '../api.js';
import { getUser, isLoggedIn } from '../session.js';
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
    maxPriceCents: maxNaira === ''
      ? undefined
      : Math.round(Number(maxNaira) * 100)
  };
}

function eventPrice(event) {
  if (Number.isFinite(event.minPriceCents)) {
    return event.minPriceCents;
  }

  if (Array.isArray(event.tiers) && event.tiers.length > 0) {
    return Math.min(...event.tiers.map((tier) => tier.priceCents));
  }

  return null;
}

function eventSeatsLeft(event) {
  if (Number.isFinite(event.seatsLeft)) {
    return event.seatsLeft;
  }

  if (Array.isArray(event.tiers)) {
    return event.tiers.reduce(
      (sum, tier) => sum + (tier.seatsLeft || 0),
      0
    );
  }

  return null;
}

function card(event) {
  const price = eventPrice(event);
  const left = eventSeatsLeft(event);

  return el('li', { class: 'card' }, [
    el('h2', {}, [
      el('a', {
        href: `/event?id=${encodeURIComponent(event.id)}`,
        text: event.title
      })
    ]),

    el('p', {
      class: 'meta',
      text: `${event.city} · ${event.venue || 'Venue to be announced'}`
    }),

    el('p', {
      class: 'meta',
      text: formatDate(event.startsAt)
    }),

    price === null
      ? el('p', { class: 'meta', text: 'Price information unavailable' })
      : el('p', {
          class: 'price',
          text: `From ${formatMoney(price)}`
        }),

    left === 0
      ? el('p', {
          class: 'badge badge-soldout',
          text: 'Sold out'
        })
      : left === null
        ? el('p', { class: 'meta', text: 'Availability unavailable' })
        : el('p', {
            class: 'meta',
            text: `${left} seats left`
          })
  ]);
}

async function load() {
  status.textContent = 'Loading events...';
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

async function fillCities() {
  try {
    const { events } = await api.listEvents();
    const cities = [...new Set(events.map((event) => event.city))]
      .filter(Boolean)
      .sort();

    citySelect.append(
      ...cities.map((city) =>
        el('option', { value: city, text: city })
      )
    );
  } catch (error) {
    status.textContent = `Could not load cities: ${error.message}`;
  }
}

function addAccountNavigation() {
  const header = document.querySelector('.site-header');
  if (!header) return;

  const user = getUser();

  const links = [
    el('a', { href: '/login.html', text: isLoggedIn() ? 'Account' : 'Login' })
  ];

  if (user?.role === 'attendee') {
    links.push(el('a', { href: '/tickets.html', text: 'My Tickets' }));
  }

  if (user?.role === 'organizer') {
    links.push(el('a', { href: '/organizer.html', text: 'Organizer Dashboard' }));
  }

  header.append(...links);
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  load();
});

for (const id of ['city', 'sort']) {
  document.querySelector(`#${id}`).addEventListener('change', load);
}

addAccountNavigation();
await fillCities();
await load();

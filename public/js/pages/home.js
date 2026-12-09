import * as api from '../api.js';
import { renderNav } from '../nav.js';
import { el, clear, formatMoney, formatDate } from '../ui.js';

renderNav();

const PAGE_SIZE = 12;
const form = document.querySelector('#filters');
const list = document.querySelector('#events');
const status = document.querySelector('#status');
const pager = document.querySelector('#pager');
let offset = 0;

function readFilters() {
  const data = new FormData(form);
  const maxNaira = data.get('maxPrice');
  return {
    q: data.get('q'),
    city: data.get('city'),
    sort: data.get('sort'),
    // The screen takes naira; the API takes whole cents. Convert once, here.
    maxPriceCents: maxNaira === '' ? undefined : Math.round(Number(maxNaira) * 100),
    limit: PAGE_SIZE,
    offset,
  };
}

function card(event) {
  return el('li', { class: 'card' }, [
    el('h2', {}, [el('a', { href: `/event?id=${encodeURIComponent(event.id)}`, text: event.title })]),
    el('p', { class: 'meta', text: `${event.city} · ${event.venue}` }),
    el('p', { class: 'meta', text: formatDate(event.startsAt) }),
    event.minPriceCents === null ? null : el('p', { class: 'price', text: `From ${formatMoney(event.minPriceCents)}` }),
    event.seatsLeft === 0
      ? el('p', { class: 'badge badge-soldout', text: 'Sold out' })
      : el('p', { class: 'meta', text: `${event.seatsLeft} seats left` }),
  ]);
}

function renderPager(total, limit) {
  clear(pager);
  const pages = Math.ceil(total / limit);
  if (pages <= 1) return;
  const current = Math.floor(offset / limit);
  const go = (page) => () => {
    offset = page * limit;
    load();
    window.scrollTo({ top: 0 });
  };
  pager.append(el('button', { type: 'button', text: 'Previous', disabled: current === 0, onclick: go(current - 1) }));
  // Show a window of page numbers around the current page, not hundreds of buttons.
  const first = Math.max(0, Math.min(current - 2, pages - 5));
  for (let page = first; page < Math.min(pages, first + 5); page += 1) {
    pager.append(
      el('button', { type: 'button', text: String(page + 1), 'aria-current': page === current ? 'page' : false, class: page === current ? 'primary' : '', onclick: go(page) }),
    );
  }
  pager.append(el('button', { type: 'button', text: 'Next', disabled: current === pages - 1, onclick: go(current + 1) }));
}

async function load() {
  status.textContent = 'Loading events…';
  clear(list);
  clear(pager);
  try {
    const { events, total, limit } = await api.listEvents(readFilters());
    if (total === 0) {
      status.textContent = 'No events match. Try changing the filters.';
      return;
    }
    status.textContent = `Showing ${offset + 1} to ${offset + events.length} of ${total} event(s)`;
    list.append(...events.map(card));
    renderPager(total, limit);
  } catch (error) {
    status.textContent = `Could not load events: ${error.message}`;
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  offset = 0; // a new search starts on page 1
  load();
});

load();

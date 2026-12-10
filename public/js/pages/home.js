import * as api from '../api.js';
import { renderNav } from '../nav.js';
import { el, clear, formatMoney } from '../ui.js';

renderNav();

const PAGE_SIZE = 12;
const form = document.querySelector('#filters');
const list = document.querySelector('#events');
const status = document.querySelector('#status');
const pager = document.querySelector('#pager');
let offset = 0;

// The search lives in the address bar (?q=...&city=...&maxPrice=...&sort=...&page=2),
// so a result can be bookmarked or sent to someone.
const FIELDS = ['q', 'city', 'maxPrice', 'sort'];
function readUrl() {
  const params = new URLSearchParams(location.search);
  for (const name of FIELDS) {
    const field = form.elements[name];
    const value = params.get(name);
    if (field && value !== null) field.value = value;
    // An unknown sort value leaves the select empty; fall back to its first option.
    if (field && name === 'sort' && field.value !== value && field.selectedIndex === -1) field.selectedIndex = 0;
  }
  const page = Number.parseInt(params.get('page') ?? '1', 10);
  offset = Number.isInteger(page) && page > 1 ? (page - 1) * PAGE_SIZE : 0;
}
function writeUrl() {
  const params = new URLSearchParams();
  const data = new FormData(form);
  for (const name of FIELDS) {
    const value = String(data.get(name) ?? '').trim();
    if (value !== '' && !(name === 'sort' && form.elements.sort.selectedIndex === 0)) params.set(name, value);
  }
  if (offset > 0) params.set('page', String(offset / PAGE_SIZE + 1));
  const query = params.toString();
  history.replaceState(null, '', query ? `?${query}` : location.pathname);
}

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

// A tint per event, the same every time, so the grid has some colour without photos.
const tintFor = (id) => `tint-${[...String(id)].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 6}`;

function seatsPill(left) {
  if (left === 0) return el('span', { class: 'pill pill-grey', text: 'Sold out' });
  if (left <= 5) return el('span', { class: 'pill pill-orange', text: `${left} left` });
  return el('span', { class: 'pill pill-green', text: 'On sale' });
}

function card(event) {
  const date = new Date(event.startsAt);
  // Add the year when the event is not in the current year, so "2 Dec" is not ambiguous.
  const otherYear = date.getFullYear() !== new Date().getFullYear();
  const when = date.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(otherYear ? { year: 'numeric' } : {}), hour: 'numeric', minute: '2-digit' });
  return el('li', { class: 'card' }, [
    el('a', { class: 'card-link', href: `/event?id=${encodeURIComponent(event.id)}` }, [
      el('div', { class: `card-cover ${tintFor(event.id)}`, 'aria-hidden': 'true' }, [
        el('span', { class: 'cover-month', text: date.toLocaleString('en-GB', { month: 'short' }) }),
        el('span', { class: 'cover-day', text: String(date.getDate()) }),
      ]),
      el('div', { class: 'card-body' }, [
        el('div', { class: 'card-top' }, [el('span', { class: 'when', text: when }), seatsPill(event.seatsLeft)]),
        el('h2', { text: event.title }),
        el('p', { class: 'meta', text: [event.venue, event.city].filter(Boolean).join(', ') }),
        el('div', { class: 'card-foot' }, [
          el('span', { class: 'meta', text: event.minPriceCents === null ? 'No tickets yet' : event.seatsLeft === 0 ? 'Sold out' : 'From' }),
          event.minPriceCents === null ? null : el('span', { class: 'price', text: formatMoney(event.minPriceCents) }),
        ]),
      ]),
    ]),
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
  writeUrl();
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

readUrl();
load();

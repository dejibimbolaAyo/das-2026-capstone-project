
import { listEvents, listCities } from '../api.js';
import { el, formatPrice} from '../ui.js';

const filterForm = document.querySelector('#filter-form');
const searchInput = document.querySelector('#search-input');
const cityFilter = document.querySelector('#city-filter');
const maxPriceInput = document.querySelector('#max-price');
const sortFilter = document.querySelector('#sort-filter');
const eventsList = document.querySelector('#events-list');
const eventsMessage = document.querySelector('#events-message');


// Get the lowest ticket price for an event
function getLowestPrice(event) {
  return Math.min(...event.tiers.map(tier => tier.priceCents));
}

// Get the total available tickets for an event
function getAvailableSeats(event) {
  return event.tiers.reduce(
    (total, tier) => total + tier.capacity - tier.sold,
    0
  );
}

// Add available cities to the city filter
async function loadCities() {
  try {
    const cities = await listCities();

    cities.forEach(city => {
      cityFilter.appendChild(
        el('option', { value: city, text: city })
      );
    });
  } catch (error) {
    eventsMessage.textContent = error.message;
  }
}

// Display events on the page
function displayEvents(events) {
  eventsList.replaceChildren();

  if (events.length === 0) {
    eventsMessage.textContent = 'No events found. Try changing your filters.';
    return;
  }

  eventsMessage.textContent = `${events.length} event(s) found.`;

  events.forEach(event => {
    const lowestPrice = getLowestPrice(event);
    const availableSeats = getAvailableSeats(event);

    const eventCard = el('article', {
      className: 'event-card'
    }, [
      el('h3', { text: event.title }),
      el('p', { text: event.description }),
      el('p', { text: `City: ${event.city}` }),
      el('p', {
        text: `Date: ${new Date(event.startsAt).toLocaleString('en-NG')}`
      }),
      el('p', {
        text: `From ${formatPrice(lowestPrice)}`
      }),
      el('p', {
        text: `${availableSeats} ticket(s) available`
      }),
      el('a', {
        href: `./event.html?id=${encodeURIComponent(event.id)}`,
        text: 'View event'
      })
    ]);

    eventsList.appendChild(eventCard);
  });
}

// Read filters and load matching events
async function applyFilters() {
  const maxPrice = maxPriceInput.value;

  const filters = {
    query: searchInput.value.trim(),
    city: cityFilter.value,
    maxPriceCents: maxPrice === '' ? undefined : Number(maxPrice) * 100,
    sortBy: sortFilter.value,
    onlyAvailable: true
  };

  try {
    eventsMessage.textContent = 'Loading events...';

    const events = await listEvents(filters);
    displayEvents(events);
  } catch (error) {
    eventsMessage.textContent = error.message;
  }
}

// Handle filter form submission
filterForm.addEventListener('submit', event => {
  event.preventDefault();
  applyFilters();
});

// Handle clearing the filters
filterForm.addEventListener('reset', () => {
  setTimeout(applyFilters, 0);
});

async function loadHomePage() {
  await loadCities();
  await applyFilters();
}

loadHomePage();

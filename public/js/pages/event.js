
import { getEvent, createBooking, pay } from '../api.js';
import { el, formatPrice} from '../ui.js';

const eventMessage = document.querySelector('#event-message');
const eventInformation = document.querySelector('#event-information');
const ticketTiers = document.querySelector('#ticket-tiers');
const checkoutSection = document.querySelector('#checkout-section');
const bookingSummary = document.querySelector('#booking-summary');
const countdown = document.querySelector('#countdown');
const paymentForm = document.querySelector('#payment-form');
const paymentMessage = document.querySelector('#payment-message');
const payButton = document.querySelector('#pay-button');

const eventId = new URLSearchParams(window.location.search).get('id');

let selectedTier = null;
let selectedQuantity = 1;
let currentBooking = null;
let countdownInterval = null;

// Display event information
function displayEvent(event) {
  eventInformation.replaceChildren(
    el('h1', { text: event.title }),
    el('p', { text: event.description }),
    el('p', { text: `City: ${event.city}` }),
    el('p', { text: `Venue: ${event.venue}` }),
    el('p', {
      text: `Date: ${new Date(event.startsAt).toLocaleString('en-NG')}`
    })
  );
}

// Display ticket tiers
function displayTicketTiers(event) {
  ticketTiers.replaceChildren();

  event.tiers.forEach(tier => {
    const availableSeats = tier.capacity - tier.sold;
    const soldOut = availableSeats === 0;

    const quantityInput = el('input', {
      type: 'number',
      min: 1,
      max: Math.min(10, availableSeats),
      value: 1,
      disabled: soldOut,
      id: `quantity-${tier.id}`
    });

    const quantityLabel = el('label', {
      htmlFor: quantityInput.id,
      text: 'Quantity'
    });

    const bookButton = el('button', {
      type: 'button',
      text: soldOut ? 'Sold out' : 'Book tickets',
      disabled: soldOut
    });

    bookButton.addEventListener('click', async () => {
      const quantity = Number(quantityInput.value);

      if (
        !Number.isInteger(quantity) ||
        quantity < 1 ||
        quantity > 10 ||
        quantity > availableSeats
      ) {
        paymentMessage.textContent =
          `Choose between 1 and ${Math.min(10, availableSeats)} tickets.`;
        return;
      }

      selectedTier = tier;
      selectedQuantity = quantity;

      await startBooking();
    });

    const tierCard = el('article', {
      className: 'ticket-card'
    }, [
      el('h3', { text: tier.name }),
      el('p', { text: `Price: ${formatPrice(tier.priceCents)}` }),
      el('p', {
        text: soldOut
          ? 'Sold out'
          : `${availableSeats} ticket(s) available`
      }),
      quantityLabel,
      quantityInput,
      bookButton
    ]);

    ticketTiers.appendChild(tierCard);
  });
}

// Create a booking
async function startBooking() {
  try {
    paymentMessage.textContent = 'Creating your booking...';

    currentBooking = await createBooking(
      selectedTier.id,
      selectedQuantity
    );

    bookingSummary.replaceChildren(
      el('p', { text: `Ticket: ${selectedTier.name}` }),
      el('p', { text: `Quantity: ${selectedQuantity}` }),
      el('p', {
        text: `Total: ${formatPrice(currentBooking.totalCents)}`
      }),
      el('p', { text: `Booking reference: ${currentBooking.reference}` })
    );

    checkoutSection.hidden = false;
    paymentForm.reset();
    paymentMessage.textContent = '';
    payButton.disabled = false;

    startCountdown();
    window.scrollTo({
      top: checkoutSection.offsetTop,
      behavior: 'smooth'
    });
  } catch (error) {
    paymentMessage.textContent = error.message;
  }
}

// Start the 10-minute countdown
function startCountdown() {
  clearInterval(countdownInterval);

  updateCountdown();

  countdownInterval = setInterval(updateCountdown, 1000);
}

// Update the countdown display
function updateCountdown() {
  const remaining = currentBooking.expiresAt - Date.now();

  if (remaining <= 0) {
    clearInterval(countdownInterval);
    countdown.textContent = 'Your booking has expired. Please book again.';
    payButton.disabled = true;
    paymentMessage.textContent = 'Booking expired.';
    return;
  }

  const minutes = Math.floor(remaining / 60000);
  const seconds = Math.floor((remaining % 60000) / 1000);

  countdown.textContent =
    `Time remaining: ${minutes}:${String(seconds).padStart(2, '0')}`;
}

// Handle payment submission
paymentForm.addEventListener('submit', async event => {
  event.preventDefault();

  if (!currentBooking) {
    paymentMessage.textContent = 'Please create a booking first.';
    return;
  }

  const cardNumber = document.querySelector('#card-number').value.trim();

  if (!cardNumber) {
    paymentMessage.textContent = 'Enter a mock card number.';
    return;
  }

  try {
    payButton.disabled = true;
    paymentMessage.textContent = 'Processing payment...';

    const paidBooking = await pay(
      currentBooking.reference,
      cardNumber
    );

    clearInterval(countdownInterval);

    paymentMessage.textContent =
      `Payment successful! Booking ${paidBooking.reference} is confirmed.`;

    countdown.textContent = 'Booking confirmed.';
  } catch (error) {
    paymentMessage.textContent = error.message;

    if (Date.now() < currentBooking.expiresAt) {
      payButton.disabled = false;
    }
  }
});

// Load the selected event
async function loadEvent() {
  if (!eventId) {
    eventMessage.textContent = 'No event was selected.';
    return;
  }

  try {
    const event = await getEvent(eventId);

    displayEvent(event);
    displayTicketTiers(event);

    eventMessage.textContent = '';
  } catch (error) {
    eventMessage.textContent = error.message;
  }
}

loadEvent();

import { getEvent, createBooking, pay } from '../api.js';
import { el, formatPrice } from '../ui.js';
import { getUser } from '../session.js';
import { renderTicketQR } from '../qr.js';

const eventMessage = document.querySelector('#event-message');
const eventInformation = document.querySelector('#event-information');
const ticketTiers = document.querySelector('#ticket-tiers');
const checkoutSection = document.querySelector('#checkout-section');
const bookingSummary = document.querySelector('#booking-summary');
const paymentForm = document.querySelector('#payment-form');
const paymentMessage = document.querySelector('#payment-message');
const payButton = document.querySelector('#pay-button');
const ticketQRSection = document.querySelector('#ticket-qr-section');
const ticketQR = document.querySelector('#ticket-qr');

let currentBooking = null;

const eventId = new URLSearchParams(window.location.search).get('id');

if (!eventId) {
  eventMessage.textContent = 'No event was selected.';
} else {
  loadEvent();
}

async function loadEvent() {
  try {
    eventMessage.textContent = 'Loading event...';

    const result = await getEvent(eventId);
    const event = result.event ?? result;

    eventMessage.textContent = '';
    document.title = `${event.title} | Event Ticketing`;

    eventInformation.replaceChildren(
      el('h1', { text: event.title }),
      el('p', { text: event.description ?? '' }),
      el('p', { text: `City: ${event.city}` }),
      el('p', { text: `Venue: ${event.venue}` }),
      el('p', {
        text: `Date: ${new Date(event.startsAt).toLocaleString()}`,
      })
    );

    displayTicketTiers(event.tiers ?? []);
  } catch (error) {
    eventMessage.textContent = error.message;
  }
}

function displayTicketTiers(tiers) {
  ticketTiers.replaceChildren();

  if (tiers.length === 0) {
    ticketTiers.textContent = 'No tickets are available for this event.';
    return;
  }

  for (const tier of tiers) {
    const remaining = Math.max(
      0,
      Number(tier.capacity) - Number(tier.sold ?? 0)
    );

    const card = el('article', { className: 'event-card' }, [
      el('h3', { text: tier.name }),
      el('p', { text: formatPrice(tier.priceCents) }),
      el('p', { text: `${remaining} seats remaining` }),
    ]);

    const quantityInput = el('input', {
      type: 'number',
      min: '1',
      max: String(remaining),
      value: '1',
      disabled: remaining === 0,
    });

    const button = el('button', {
      type: 'button',
      text: remaining > 0 ? 'Book tickets' : 'Sold out',
      disabled: remaining === 0,
    });

    button.addEventListener('click', async () => {
      if (!getUser()) {
        window.location.href = './login.html';
        return;
      }

      const quantity = Number(quantityInput.value);

      if (!Number.isInteger(quantity) || quantity < 1 || quantity > remaining) {
        eventMessage.textContent = 'Please enter a valid ticket quantity.';
        return;
      }

      button.disabled = true;
      eventMessage.textContent = 'Creating your booking...';

      try {
        const result = await createBooking(tier.id, quantity);
        currentBooking = result.booking ?? result;

        displayBooking(currentBooking);
        eventMessage.textContent = 'Your booking has been created.';
      } catch (error) {
        eventMessage.textContent = error.message;
      } finally {
        button.disabled = false;
      }
    });

    card.append(quantityInput, button);
    ticketTiers.appendChild(card);
  }
}

function displayBooking(booking) {
  checkoutSection.hidden = false;

  bookingSummary.replaceChildren(
    el('p', { text: `Booking reference: ${booking.reference}` }),
    el('p', { text: `Quantity: ${booking.quantity}` }),
    el('p', { text: `Total: ${formatPrice(booking.amountCents)}` }),
    el('p', { text: `Status: ${booking.status}` })
  );

  const isPaid = booking.status === 'paid' && booking.ticketToken;

  ticketQRSection.hidden = !isPaid;

  if (isPaid) {
    renderTicketQR(booking.ticketToken, ticketQR);
  } else {
    ticketQR.replaceChildren();
  }

  paymentForm.hidden = booking.status !== 'pending';
  paymentMessage.textContent = '';
}

paymentForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  if (!currentBooking || currentBooking.status !== 'pending') {
    paymentMessage.textContent = 'There is no pending booking to pay for.';
    return;
  }

  const cardNumber = document.querySelector('#card-number').value.trim();

  payButton.disabled = true;
  paymentMessage.textContent = 'Processing demo payment...';

  try {
    const result = await pay(currentBooking.reference, cardNumber);
    currentBooking = result.booking ?? result;

    displayBooking(currentBooking);

    if (currentBooking.status === 'paid') {
      paymentMessage.textContent = 'Payment successful! Your ticket is confirmed.';
      paymentForm.reset();
    } else {
      paymentMessage.textContent = 'Payment was not completed.';
    }
  } catch (error) {
    paymentMessage.textContent = error.message;
  } finally {
    payButton.disabled = false;
  }
});

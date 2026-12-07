import { listMyBookings } from '../api.js';
import { formatMoney, formatDate } from '../ui.js';

const ticketsList = document.querySelector('#tickets-list');
const pageMessage = document.querySelector('#page-message');

async function loadTickets() {
  ticketsList.textContent = 'Loading your tickets...';

  try {
    const result = await listMyBookings();
    ticketsList.replaceChildren();

    if (!result.bookings || result.bookings.length === 0) {
      ticketsList.textContent = 'You have no bookings yet.';
      return;
    }

    for (const booking of result.bookings) {
      const card = document.createElement('article');
      card.className = 'card';

      const title = document.createElement('h2');
      title.textContent = booking.event?.title || 'Event';

      const details = document.createElement('p');
      details.textContent =
        `Ticket: ${booking.tierName || 'Standard'} | ` +
        `Quantity: ${booking.quantity} | ` +
        `Amount: ${formatMoney(booking.amountCents)}`;

      const reference = document.createElement('p');
      reference.textContent = `Reference: ${booking.reference}`;

      const status = document.createElement('p');
      status.textContent = `Payment status: ${booking.status}`;

      card.append(title, details, reference, status);
      ticketsList.append(card);
    }
  } catch (error) {
    ticketsList.textContent = 'Could not load your tickets.';
    pageMessage.textContent = error.message;
  }
}

loadTickets();
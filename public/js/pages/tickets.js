import * as api from '../api.js';
import { requireRole } from '../session.js';
import { el, clear, formatMoney, formatDate } from '../ui.js';

const status = document.querySelector('#status');
const tickets = document.querySelector('#tickets');

async function loadTickets() {
  if (!requireRole('attendee')) return;

  status.textContent = 'Loading your tickets...';
  clear(tickets);

  try {
    const result = await api.getMyBookings();
    const bookings = result.bookings ?? [];

    if (bookings.length === 0) {
      status.textContent = 'You have not booked any tickets yet.';
      return;
    }

    status.textContent = `You have ${bookings.length} booking(s).`;

    for (const booking of bookings) {
      tickets.append(await createTicketItem(booking));
    }
  } catch (error) {
    status.textContent = `Could not load your tickets: ${error.message}`;
  }
}

async function createTicketItem(booking) {
  let eventTitle = `Event ${booking.eventId}`;

  try {
    const event = await api.getEvent(booking.eventId);
    eventTitle = event.title;
  } catch {
    // Keep the event ID as a fallback if the event is no longer available.
  }

  const details = el('div', { class: 'tier-info' }, [
    el('p', { class: 'section-kicker', text: 'SPIDGE EVENTS / BOOKING' }),
    el('h2', { class: 'ticket-event-title', text: eventTitle }),
    el('p', { class: 'meta', text: `Booking reference: ${booking.reference}` }),
    el('p', { text: `Quantity: ${booking.quantity}` }),
    el('p', { class: 'price ticket-price', text: formatMoney(booking.amountCents) }),
    el('p', { class: 'meta', text: `Status: ${booking.status}` }),
    el('p', { class: 'meta', text: `Booked: ${formatDate(booking.createdAt)}` }),
  ]);

  const item = el('li', { class: 'tier ticket-card' }, [details]);

  if (booking.status === 'pending') {
    const message = el('p', { role: 'alert', class: 'error', text: '' });
    const cancelButton = el('button', {
      type: 'button',
      class: 'primary',
      text: 'Cancel booking',
    });

    cancelButton.addEventListener('click', async () => {
      if (!window.confirm('Are you sure you want to cancel this booking?')) return;

      cancelButton.disabled = true;
      cancelButton.textContent = 'Cancelling...';
      message.textContent = '';

      try {
        await api.cancelBooking(booking.reference);
        await loadTickets();
      } catch (error) {
        message.textContent = error.message;
        cancelButton.disabled = false;
        cancelButton.textContent = 'Cancel booking';
      }
    });

    item.append(cancelButton, message);
  }

  return item;
}

loadTickets();


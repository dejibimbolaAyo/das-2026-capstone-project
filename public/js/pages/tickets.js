
import { listMyBookings, cancelBooking } from '../api.js';
import { requireAuth, logout } from '../session.js';
import { el, formatPrice } from '../ui.js';
import { renderTicketQR } from '../qr.js';

const message = document.querySelector('#tickets-message');
const list = document.querySelector('#tickets-list');
const logoutButton = document.querySelector('#logout-button');

if (logoutButton) {
  logoutButton.addEventListener('click', logout);
}

if (requireAuth('attendee')) {
  loadTickets();
}

async function loadTickets() {
  try {
    const result = await listMyBookings();
    const bookings = Array.isArray(result)
      ? result
      : result.bookings ?? [];

    list.replaceChildren();

    if (bookings.length === 0) {
      message.textContent = 'You have not booked any tickets yet.';
      return;
    }

    message.textContent = '';

    for (const booking of bookings) {
      const card = el('article', { className: 'event-card' }, [
        el('h2', { text: booking.eventTitle ?? 'Event booking' }),
        el('p', { text: `Reference: ${booking.reference}` }),
        el('p', { text: `Quantity: ${booking.quantity}` }),
        el('p', {
          text: `Total: ${formatPrice(booking.amountCents)}`
        }),
        el('p', { text: `Status: ${booking.status}` }),
      ]);

      if (booking.status === 'pending') {
        const cancelButton = document.createElement('button');

        cancelButton.type = 'button';
        cancelButton.className = 'button button-danger';
        cancelButton.textContent = 'Cancel Booking';

        cancelButton.addEventListener('click', async () => {
          const confirmed = window.confirm(
            'Are you sure you want to cancel this booking?'
          );

          if (!confirmed) return;

          cancelButton.disabled = true;
          cancelButton.textContent = 'Cancelling...';
          message.textContent = '';

          try {
            await cancelBooking(booking.reference);
            message.textContent = 'Your booking has been cancelled.';
            await loadTickets();
          } catch (error) {
            message.textContent = error.message;
            cancelButton.disabled = false;
            cancelButton.textContent = 'Cancel Booking';
          }
        });

        card.appendChild(cancelButton);
      }

      if (booking.status === 'paid' && booking.ticketToken) {
        const qrSection = document.createElement('div');
        const heading = el('h3', { text: 'Your ticket QR code' });
        const description = el('p', {
          text: 'Show this code to staff at the event entrance.',
        });
        const qrContainer = document.createElement('div');

        qrSection.append(heading, description, qrContainer);
        renderTicketQR(booking.ticketToken, qrContainer);
        card.appendChild(qrSection);
      }

      list.appendChild(card);
    }
  } catch (error) {
    message.textContent = error.message;
  }
}

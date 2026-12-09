import {
  acceptWaitlistOffer,
  cancelBooking,
  getCurrentUser,
  getEvent,
  getTicketCode,
  listMyBookings,
  listMyWaitlist,
  previewCancellation,
} from '../api.js';
import { clearSession } from '../session.js';
import { el, formatPrice } from '../ui.js';
import { generateQR } from '../qr.js';

const app = document.querySelector('#app');
let offerIntervals = [];

function errorPanel(message) {
  return el(
    'section',
    { className: 'event-detail' },
    el('p', { className: 'notice', role: 'alert' }, message),
    el('a', { href: '/login.html' }, 'Sign in'),
  );
}

function safeErrorMessage(error) {
  if (error?.code === 'EVENT_STARTED') return 'This event has started, so the booking can no longer be cancelled.';
  if (error?.code === 'BOOKING_EXPIRED') return 'This unpaid booking has expired.';
  if (error?.code === 'OFFER_EXPIRED') return 'This waitlist offer expired and the seat has passed to the next person.';
  if (error?.code === 'INVALID_TRANSITION') return 'This booking or offer is no longer available.';
  if (error?.code === 'UNAUTHENTICATED') return 'Please sign in again.';
  return 'The request could not be completed. Please try again.';
}

async function eventForBooking(booking) {
  try {
    return await getEvent(booking.eventId);
  } catch {
    return { title: 'Event details are no longer public', tiers: [] };
  }
}

async function bookingCard(booking, event) {
  const tier = event.tiers.find((candidate) => candidate.id === booking.tierId);
  const message = el('p', { className: 'form-message', role: 'status', 'aria-live': 'polite' });
  const card = el(
    'article',
    { className: 'event-card' },
    el('h2', {}, event.title),
    el('p', {}, `Ticket type: ${tier?.name ?? 'Ticket'}`),
    el('p', {}, `Reference: ${booking.reference}`),
    el('p', {}, `Quantity: ${booking.quantity}`),
    el('p', {}, `Amount: ${formatPrice(booking.amountCents)}`),
    el('p', {}, `Status: ${booking.status}`),
  );

  if (booking.status === 'paid') {
    const qrPanel = el('div', { className: 'ticket-qr', role: 'group', 'aria-label': 'Ticket QR code' });
    try {
      const { code } = await getTicketCode(booking.reference);
      const svg = generateQR(code, 192);
      if (!svg) {
        qrPanel.append(el('p', { className: 'form-message', role: 'alert' }, 'The QR code could not be generated.'));
      } else {
        qrPanel.append(
          el('img', {
            src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
            alt: `QR code for paid booking ${booking.reference}`,
            width: 192,
            height: 192,
          }),
          el('p', { className: 'muted' }, 'Show this code to event staff at check-in.'),
        );
      }
    } catch {
      qrPanel.append(el('p', { className: 'form-message', role: 'alert' }, 'The ticket QR code could not be loaded.'));
    }
    card.append(qrPanel);
  }

  if (booking.status === 'refunded' || booking.status === 'cancelled') {
    if (booking.refundCents > 0) card.append(el('p', {}, `Refund: ${formatPrice(booking.refundCents)}`));
  }

  if (booking.status === 'pending' || booking.status === 'paid') {
    let previewed = false;
    const cancel = el('button', {
      type: 'button',
      onClick: async () => {
        cancel.disabled = true;
        if (!previewed) {
          message.textContent = 'Checking the refund amount...';
          try {
            const preview = await previewCancellation(booking.reference);
            previewed = true;
            message.textContent = booking.status === 'paid'
              ? `Estimated refund: ${formatPrice(preview.refundCents)}. Confirm cancellation?`
              : 'This booking is unpaid; no refund is due. Confirm cancellation?';
            cancel.textContent = 'Confirm cancellation';
          } catch (error) {
            message.textContent = safeErrorMessage(error);
          }
          cancel.disabled = false;
          return;
        }

        message.textContent = 'Cancelling booking...';
        try {
          await cancelBooking(booking.reference);
          await loadTickets();
        } catch (error) {
          message.textContent = safeErrorMessage(error);
          cancel.disabled = false;
        }
      },
    }, 'Cancel booking');
    card.append(cancel, message);
  }
  return card;
}

function countdownText(expiresAt) {
  const secondsLeft = Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 1000));
  const minutes = Math.floor(secondsLeft / 60);
  const seconds = secondsLeft % 60;
  return { secondsLeft, label: `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}` };
}

function waitlistCard(entry) {
  const message = el('p', { className: 'form-message', role: 'status', 'aria-live': 'polite' });
  const children = [
    el('h2', {}, entry.eventTitle),
    el('p', {}, `Ticket type: ${entry.tierName}`),
    el('p', {}, `Quantity requested: ${entry.quantity}`),
    el('p', {}, `Waitlist status: ${entry.status}`),
  ];

  if (entry.status === 'offered') {
    const countdown = el('p', { className: 'countdown', role: 'timer', 'aria-label': 'Waitlist offer time remaining' });
    let expiryHandled = false;
    const accept = el('button', {
      type: 'button',
      onClick: async () => {
        accept.disabled = true;
        message.textContent = 'Accepting the offer...';
        try {
          const booking = await acceptWaitlistOffer(entry.id);
          message.textContent = `Seat accepted. Booking reference: ${booking.reference}`;
          await loadTickets();
        } catch (error) {
          message.textContent = safeErrorMessage(error);
          if (error.code === 'OFFER_EXPIRED') await loadTickets();
          else accept.disabled = false;
        }
      },
    }, 'Accept offer');

    const updateCountdown = () => {
      const { secondsLeft, label } = countdownText(entry.expiresAt);
      countdown.textContent = label;
      if (secondsLeft === 0 && !expiryHandled) {
        expiryHandled = true;
        accept.disabled = true;
        message.textContent = 'Offer expired. Updating the waitlist...';
        void loadTickets();
      }
    };
    updateCountdown();
    if (!accept.disabled) offerIntervals.push(setInterval(updateCountdown, 1000));
    children.push(el('p', {}, 'This offer expires in:'), countdown, accept);
  } else {
    children.push(el('p', { className: 'muted' }, 'You will see an offer here if seats become available.'));
  }
  children.push(message);
  return el('article', { className: 'event-card' }, ...children);
}

async function loadTickets() {
  for (const interval of offerIntervals) clearInterval(interval);
  offerIntervals = [];
  app.setAttribute('aria-busy', 'true');
  try {
    const user = await getCurrentUser();
    if (user.role !== 'attendee') {
      app.replaceChildren(errorPanel('This page is for attendee accounts.'));
      return;
    }

    const [{ bookings }, { entries }] = await Promise.all([listMyBookings(), listMyWaitlist()]);
    const bookingCards = await Promise.all(bookings.map(async (booking) => bookingCard(booking, await eventForBooking(booking))));
    const waitingCards = entries.map(waitlistCard);

    app.replaceChildren(
      el('h1', { className: 'page-heading' }, 'My tickets'),
      el('p', { className: 'lead' }, `Bookings for ${user.email}`),
      el('h2', {}, 'Bookings'),
      bookings.length
        ? el('section', { className: 'event-grid', 'aria-label': 'Your bookings' }, ...bookingCards)
        : el('p', { className: 'empty-state' }, 'You do not have any bookings yet.'),
      el('h2', {}, 'Waitlist'),
      entries.length
        ? el('section', { className: 'event-grid', 'aria-label': 'Your waitlist entries' }, ...waitingCards)
        : el('p', { className: 'empty-state' }, 'You are not on any waitlists.'),
    );
  } catch (error) {
    if (error.code === 'UNAUTHENTICATED') {
      clearSession();
      app.replaceChildren(errorPanel('Sign in to see your tickets.'));
    } else {
      app.replaceChildren(errorPanel('Your tickets could not be loaded. Please try again.'));
    }
  } finally {
    app.setAttribute('aria-busy', 'false');
  }
}

loadTickets();

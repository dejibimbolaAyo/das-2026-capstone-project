import {
  acceptWaitlistOffer,
  cancelBooking,
  listMyBookings,
  listWaitlistOffers,
  previewRefund,
} from '../api.js';
import { currentUser, logout } from '../session.js';
import { el, formatEventDate, formatPrice } from '../ui.js';

const app = document.querySelector('#app');

function showError(message) {
  app.replaceChildren(
    el('h1', {}, 'Tickets unavailable'),
    el('p', { className: 'error-message', role: 'alert' }, message),
    el('a', { className: 'button button-secondary', href: '/login.html' }, 'Sign in'),
  );
}

function bookingCard(booking) {
  const actions = [];
  const ticketCode = booking.status === 'paid' && booking.ticketCode
    ? el('div', { className: 'ticket-code-field' }, [
      el('label', { htmlFor: `ticket-code-${booking.reference}` },
        'Signed ticket code (select and copy for check-in)'),
      el('textarea', {
        id: `ticket-code-${booking.reference}`,
        className: 'ticket-code',
        readOnly: true,
        rows: 3,
        'aria-label': 'Signed ticket code',
        value: booking.ticketCode,
      }),
    ])
    : null;
  if (booking.status === 'paid') {
    const cancelButton = el('button', {
      className: 'button button-secondary',
      type: 'button',
      onclick: async () => {
        try {
          const preview = await previewRefund(booking.reference);
          if (!window.confirm(`Refund amount: ${formatPrice(preview.refundCents)}. Confirm cancellation?`)) return;
          cancelButton.disabled = true;
          await cancelBooking(booking.reference);
          window.location.reload();
        } catch (error) {
          cancelButton.disabled = false;
          window.alert(error.message);
        }
      },
    }, 'Cancel and request refund');
    actions.push(cancelButton);
  }
  return el('article', { className: 'booking-card' }, [
    el('div', {}, [
      el('p', { className: 'eyebrow' }, booking.status),
      el('h2', {}, booking.event.title),
      el('p', { className: 'muted' }, formatEventDate(booking.event.startsAt)),
    ]),
    el('dl', { className: 'booking-details' }, [
      el('div', {}, [el('dt', {}, 'Ticket'), el('dd', {}, booking.tier.name)]),
      el('div', {}, [el('dt', {}, 'Quantity'), el('dd', {}, String(booking.quantity))]),
      el('div', {}, [el('dt', {}, 'Booking reference'), el('dd', {}, booking.reference)]),
      el('div', {}, [el('dt', {}, 'Total'), el('dd', {}, formatPrice(booking.amountCents))]),
    ]),
    ticketCode,
    ...actions,
  ]);
}

function offerCard(offer) {
  if (offer.status !== 'offered') return null;
  const countdown = el('strong', { className: 'countdown', 'aria-live': 'polite' });
  const acceptButton = el('button', {
    className: 'button',
    type: 'button',
  }, 'Accept');
  const card = el('article', { className: 'booking-card' }, [
    el('p', { className: 'eyebrow' }, 'Waitlist offer'),
    el('p', {}, 'Time remaining: ', countdown),
    acceptButton,
  ]);
  acceptButton.onclick = async () => {
    try {
      acceptButton.disabled = true;
      await acceptWaitlistOffer(offer.id);
      window.location.reload();
    } catch (error) {
      acceptButton.disabled = false;
      window.alert(error.message);
    }
  };
  const updateCountdown = () => {
    const remaining = Math.max(0, Date.parse(offer.expiresAt) - Date.now());
    const minutes = Math.floor(remaining / 60000);
    const seconds = Math.floor((remaining % 60000) / 1000);
    countdown.textContent = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    if (remaining === 0) acceptButton.disabled = true;
  };
  updateCountdown();
  window.setInterval(updateCountdown, 1000);
  return card;
}

async function loadPage() {
  try {
    const user = await currentUser();
    if (!user) {
      app.replaceChildren(
        el('h1', {}, 'Sign in to see your tickets'),
        el('p', { className: 'muted' }, 'Your bookings are private to your account.'),
        el('a', { className: 'button', href: '/login.html' }, 'Sign in'),
      );
      return;
    }
    if (user.role !== 'attendee') {
      showError('This page is for attendee accounts. Sign in with an attendee account to continue.');
      return;
    }

    const bookings = await listMyBookings();
    const offers = await listWaitlistOffers();
    app.replaceChildren(
      el('section', { className: 'page-intro' }, [
        el('p', { className: 'eyebrow' }, 'Your account'),
        el('h1', {}, 'My tickets'),
        el('p', { className: 'muted' }, `Signed in as ${user.email}`),
        el('button', {
          className: 'button button-secondary',
          type: 'button',
          onclick: () => {
            logout();
            window.location.assign('/login.html');
          },
        }, 'Sign out'),
      ]),
      bookings.length
        ? el('section', { className: 'booking-list', 'aria-label': 'Your bookings' },
          bookings.map(bookingCard))
        : el('p', { className: 'empty-state', role: 'status' }, 'You have no bookings yet.'),
      offers.some((offer) => offer.status === 'offered')
        ? el('section', { className: 'booking-list', 'aria-label': 'Waitlist offers' },
          offers.map(offerCard).filter((card) => card))
        : null,
    );
  } catch (error) {
    showError(error.message);
  }
}

loadPage();

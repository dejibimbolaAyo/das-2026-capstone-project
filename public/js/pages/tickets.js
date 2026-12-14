
import * as api from '../api.js';
import { getUser, clearSession } from '../session.js';
import {
  el,
  clear,
  formatMoney,
  formatDate,
  formatCountdown,
} from '../ui.js';

const user = getUser();

const main = document.querySelector('main');
const list = document.querySelector('#bookings');
const status = document.querySelector('#status');
const waitlistList = document.querySelector('#waitlist-offers');
const waitlistStatus = document.querySelector('#waitlist-status');
const welcome = document.querySelector('#welcome');
const logoutButton = document.querySelector('#logout');

let waitlistTimer = null;

let waitlistRefreshTimer = null;
let waitlistRefreshInProgress = false;

function calculateRefundPreview(amountCents, startsAt) {
  const eventTime = new Date(startsAt).getTime();
  const timeRemaining = eventTime - Date.now();

  if (
    !Number.isFinite(eventTime) ||
    !Number.isFinite(amountCents) ||
    amountCents < 0 ||
    timeRemaining <= 0
  ) {
    return null;
  }

  const daysRemaining = timeRemaining / (24 * 60 * 60 * 1000);

  let refundPercentage = 0;

  if (daysRemaining >= 7) {
    refundPercentage = 100;
  } else if (daysRemaining >= 2) {
    refundPercentage = 50;
  }

  const refundCents = Math.floor(
    (amountCents * refundPercentage) / 100,
  );

  return { refundPercentage, refundCents };
}

function logout() {
  clearSession();
  window.location.href = '/login.html';
}

if (logoutButton) {
  logoutButton.addEventListener('click', logout);
}

if (!main) {
  throw new Error('Page is missing its main element.');
}

if (!user || user.role !== 'attendee') {
  clear(main);

  main.append(
    el('h1', { text: 'Attendee access required' }),
    el('p', {
      text: 'Please sign in with an attendee account.',
    }),
    el('a', {
      href: '/login.html',
      text: 'Go to login',
    }),
  );
} else {
  if (welcome) {
    welcome.textContent =
      `Welcome, ${user.name}. Here are your bookings.`;
  }

  await loadBookings();
  await loadWaitlistOffers();
}

async function loadBookings() {
  if (!list || !status) return;

  status.textContent = 'Loading your bookings...';
  clear(list);

  try {
    const result = await api.getMyBookings();
    const bookings = result.bookings || [];

    if (bookings.length === 0) {
      status.textContent = 'You have no bookings yet.';
      return;
    }

    status.textContent = `${bookings.length} booking(s) found.`;

    for (const booking of bookings) {
      list.append(createBookingCard(booking));
    }
  } catch (error) {
    status.textContent =
      `Could not load bookings: ${error.message}`;
  }
}

function createBookingCard(booking) {
  const event = booking.event || {};

  const card = el('li', { class: 'card' }, [
    el('h2', { text: event.title || 'Event' }),
    el('p', {
      class: 'meta',
      text: `${event.city || ''} · ${event.venue || ''}`,
    }),
    el('p', {
      class: 'meta',
      text: event.startsAt
        ? formatDate(event.startsAt)
        : 'Date unavailable',
    }),
    el('p', { text: `Ticket: ${booking.tierName || 'Ticket'}` }),
    el('p', { text: `Quantity: ${booking.quantity}` }),
    el('p', {
      class: 'price',
      text: formatMoney(booking.amountCents),
    }),
    el('p', { text: `Reference: ${booking.reference}` }),
    el('p', {
      class: 'meta',
      text: `Booking status: ${booking.status}`,
    }),
  ]);

  if (booking.status === 'pending') {
    const paymentMessage = el('p', {
      class: 'error',
      role: 'alert',
      text: '',
    });

    const paymentSelect = el('select', {}, [
      el('option', {
        value: 'tok_success',
        text: 'Test payment - successful',
      }),
      el('option', {
        value: 'tok_declined',
        text: 'Test payment - declined',
      }),
    ]);

    const payButton = el('button', {
      type: 'button',
      class: 'primary',
      text: 'Pay now',
    });

    payButton.addEventListener('click', async () => {
      payButton.disabled = true;
      paymentSelect.disabled = true;
      paymentMessage.textContent = '';

      try {
        await api.pay(booking.reference, paymentSelect.value);
        await loadBookings();
      } catch (error) {
        paymentMessage.textContent =
          error.code === 'PAYMENT_DECLINED'
            ? 'Payment declined. You can try again.'
            : error.message;

        payButton.disabled = false;
        paymentSelect.disabled = false;
      }
    });

    const cancelButton = el('button', {
      type: 'button',
      text: 'Cancel booking',
    });

    cancelButton.addEventListener('click', async () => {
      const confirmed = window.confirm(
        'Are you sure you want to cancel this unpaid booking?',
      );

      if (!confirmed) return;

      cancelButton.disabled = true;
      paymentMessage.textContent = '';

      try {
        await api.cancelBooking(booking.reference);
        await loadBookings();
      } catch (error) {
        paymentMessage.textContent = error.message;
        cancelButton.disabled = false;
      }
    });

    card.append(
      el('p', {}, [
        el('label', {}, ['Payment method ', paymentSelect]),
      ]),
      payButton,
      cancelButton,
      paymentMessage,
    );
  }

  if (booking.status === 'paid') {
    const qrSection = el('section', {
      class: 'ticket-qr',
    });

    qrSection.append(
      el('h3', { text: 'Your ticket QR code' }),
    );

    if (booking.ticketToken && window.QRCode?.toDataURL) {
      const qrImage = el('img', {
        class: 'ticket-qr-image',
        alt: 'QR code for booking ' + booking.reference,
        width: 220,
        height: 220,
        loading: 'lazy',
      });

      const qrMessage = el('p', {
        class: 'meta',
        role: 'status',
        text: 'Generating your ticket QR code...',
      });

      qrSection.append(qrImage, qrMessage);

      window.QRCode.toDataURL(booking.ticketToken, {
        width: 220,
        margin: 2,
        errorCorrectionLevel: 'M',
      })
        .then((dataUrl) => {
          qrImage.src = dataUrl;
          qrMessage.textContent =
            'Present this QR code to staff at the event entrance.';
        })
        .catch(() => {
          qrMessage.textContent =
            'Could not generate your QR code. Please reload the page.';
        });
    } else {
      qrSection.append(
        el('p', {
          class: 'error',
          text: 'Your ticket QR code is currently unavailable.',
        }),
      );
    }

    card.append(qrSection);

    const cancelMessage = el('p', {
      class: 'error',
      role: 'alert',
      text: '',
    });

    const cancelButton = el('button', {
      type: 'button',
      text: 'Cancel ticket',
    });

    cancelButton.addEventListener('click', async () => {
      const preview = calculateRefundPreview(
        booking.amountCents,
        event.startsAt,
      );

      if (!preview) {
        cancelMessage.textContent =
          'This event has already started or its date is unavailable. Cancellation is not available.';
        return;
      }

      const confirmed = window.confirm(
        `Cancellation refund preview:\n\n` +
        `Booking amount: ${formatMoney(booking.amountCents)}\n` +
        `Refund percentage: ${preview.refundPercentage}%\n` +
        `Estimated refund: ${formatMoney(preview.refundCents)}\n\n` +
        `Do you want to continue?`,
      );

      if (!confirmed) return;

      cancelButton.disabled = true;
      cancelMessage.textContent = '';

      try {
        await api.cancelBooking(booking.reference);
        await loadBookings();
      } catch (error) {
        cancelMessage.textContent = error.message;
        cancelButton.disabled = false;
      }
    });

    card.append(cancelButton, cancelMessage);
  }

  return card;
}

async function loadWaitlistOffers() {
  if (!waitlistList || !waitlistStatus) return;

  waitlistStatus.textContent = 'Loading your waitlist offers...';
  clear(waitlistList);

  if (waitlistTimer) {
    clearInterval(waitlistTimer);
    waitlistTimer = null;
  }

  try {
    const result = await api.getMyWaitlist();
    const offers = result.offers || [];

    if (offers.length === 0) {
      waitlistStatus.textContent = 'You have no waitlist offers yet.';
      return;
    }

    waitlistStatus.textContent =
      `${offers.length} waitlist offer(s) found.`;

    for (const offer of offers) {
      waitlistList.append(createWaitlistOfferCard(offer));
    }

    updateOfferCountdowns();
    waitlistTimer = setInterval(updateOfferCountdowns, 1000);
  } catch (error) {
    waitlistStatus.textContent =
      `Could not load waitlist offers: ${error.message}`;
  }
}

function createWaitlistOfferCard(offer) {
  const countdown = el('p', {
    class: 'offer-countdown',
    text: '',
  });

  const message = el('p', {
    role: 'status',
    class: 'status',
    text: '',
  });

  const acceptButton = el('button', {
    type: 'button',
    class: 'primary',
    text: 'Accept offer',
  });

  const card = el('li', { class: 'card' }, [
    el('h3', { text: 'Ticket waitlist offer' }),
    el('p', { text: `Ticket tier: ${offer.tierId}` }),
    el('p', { text: `Quantity: ${offer.quantity}` }),
    el('p', {
      class: 'meta',
      text: `Offer expires: ${formatDate(offer.expiresAt)}`,
    }),
    countdown,
    acceptButton,
    message,
  ]);

  if (offer.status !== 'offered') {
    acceptButton.disabled = true;
    acceptButton.hidden = true;
    countdown.textContent =
      offer.status === 'accepted'
        ? 'Offer accepted.'
        : 'This offer is no longer active.';
  }

  acceptButton.addEventListener('click', async () => {
    acceptButton.disabled = true;
    message.textContent = '';

    try {
      const booking = await api.acceptWaitlistOffer(offer.id);

      message.textContent =
        `Offer accepted. Your booking reference is ${booking.reference}. Please complete payment in My Tickets.`;

      await loadBookings();
      await loadWaitlistOffers();
    } catch (error) {
      message.textContent = error.message;

      if (error.code === 'OFFER_EXPIRED') {
        countdown.textContent = 'This offer has expired.';
        acceptButton.disabled = true;
        await loadWaitlistOffers();
      } else {
        acceptButton.disabled = false;
      }
    }
  });

  card.dataset.expiresAt = offer.expiresAt;
  card.dataset.offerStatus = offer.status;

  return card;
}


async function refreshExpiredOffers() {
  if (waitlistRefreshInProgress) return;

  waitlistRefreshInProgress = true;

  try {
    await loadWaitlistOffers();
  } finally {
    waitlistRefreshInProgress = false;
  }
}


function updateOfferCountdowns() {
  if (!waitlistList || !waitlistStatus) return;

  const cards = waitlistList.querySelectorAll('.card');
  let activeOffers = 0;

  for (const card of cards) {
    if (card.dataset.offerStatus !== 'offered') continue;

    activeOffers++;

    const expiresAt = new Date(card.dataset.expiresAt).getTime();
    const remainingSeconds = Math.max(
      0,
      Math.floor((expiresAt - Date.now()) / 1000),
    );

    const countdown = card.querySelector('.offer-countdown');
    const acceptButton = card.querySelector('button');

    if (remainingSeconds === 0 && acceptButton) {
      acceptButton.disabled = true;
    }

    if (countdown) {
      countdown.textContent =
        remainingSeconds > 0
          ? `Time remaining: ${formatCountdown(remainingSeconds)}`
          : 'Offer deadline reached. Checking offer status...';
    }
  }

  if (activeOffers > 0) {
    const allExpired = [...cards]
      .filter((card) => card.dataset.offerStatus === 'offered')
      .every((card) => {
        return new Date(card.dataset.expiresAt).getTime() <= Date.now();
      });

    if (allExpired && waitlistTimer) {
      clearInterval(waitlistTimer);
      waitlistTimer = null;

      waitlistStatus.textContent =
        'Offer expired. Checking for updated offers...';

      if (waitlistRefreshTimer) {
        clearTimeout(waitlistRefreshTimer);
      }

      waitlistRefreshTimer = setTimeout(
        refreshExpiredOffers,
        15000,
      );
    }
  }
}

window.addEventListener('beforeunload', () => {
  if (waitlistTimer) clearInterval(waitlistTimer);
  if (waitlistRefreshTimer) clearTimeout(waitlistRefreshTimer);
});

import { listMyBookings, cancelBooking, listMyWaitlistOffers, acceptWaitlistOffer, getTicket } from '../api.js';
import { el, clear, formatMoney, formatDate, formatCountdown } from '../ui.js';
import { renderNavigation } from '../nav.js';

const status = document.querySelector('#status');
const bookingsContainer = document.querySelector('#bookings');
const offersContainer = document.querySelector('#waitlist-offers');

const DAY_MS = 24 * 60 * 60 * 1000;

let offerCountdownInterval;

async function loadOffers() {
  if (offerCountdownInterval) {
    clearInterval(offerCountdownInterval);
    offerCountdownInterval = null;
  }

  clear(offersContainer);

  try {
    const result = await listMyWaitlistOffers();
    const offers = result.offers || [];

    if (offers.length === 0) {
      offersContainer.append(
        el('p', { text: 'You have no active timed waitlist offers.' }),
      );
      return;
    }

    const countdowns = [];

    for (const offer of offers) {
      const countdown = el('p', {
        text: 'Calculating time remaining...',
        role: 'timer',
        'aria-live': 'off',
      });

      const acceptButton = el('button', {
        type: 'button',
        text: 'Accept offer',
        onclick: async () => {
          acceptButton.disabled = true;
          acceptButton.textContent = 'Accepting...';

          try {
            await acceptWaitlistOffer(offer.id);
            status.textContent = 'Your waitlist offer has been accepted.';
            await Promise.all([loadOffers(), loadBookings()]);
          } catch (error) {
            status.textContent =
              error.message || 'Unable to accept this waitlist offer.';
            acceptButton.disabled = false;
            acceptButton.textContent = 'Accept offer';
          }
        },
      });

      offersContainer.append(
        el('article', { class: 'booking-card' }, [
          el('h2', { text: offer.eventTitle || 'Event details unavailable' }),
          el('p', { text: `Ticket type: ${offer.tierName}` }),
          el('p', { text: `Quantity offered: ${offer.quantity}` }),
          el('p', { text: `Event date: ${formatDate(offer.eventStartsAt)}` }),
          el('p', { text: `Offer expires: ${formatDate(offer.expiresAt)}` }),
          countdown,
          acceptButton,
        ]),
      );

      countdowns.push({ offer, countdown, acceptButton });
    }

    function updateCountdowns() {
      let hasExpired = false;
      const now = Date.now();

      for (const item of countdowns) {
        const seconds = Math.ceil(
          (new Date(item.offer.expiresAt).getTime() - now) / 1000,
        );

        if (!Number.isFinite(seconds) || seconds <= 0) {
          item.countdown.textContent = 'Offer expired. Refreshing offers...';
          item.acceptButton.disabled = true;
          hasExpired = true;
        } else {
          item.countdown.textContent =
            `Time remaining: ${formatCountdown(seconds)}`;
        }
      }

      if (hasExpired) {
        clearInterval(offerCountdownInterval);
        offerCountdownInterval = null;
        loadOffers();
      }
    }

    updateCountdowns();

    if (countdowns.some(({ offer }) =>
      new Date(offer.expiresAt).getTime() > Date.now()
    )) {
      offerCountdownInterval = setInterval(updateCountdowns, 1000);
    }
  } catch (error) {
    offersContainer.append(
      el('p', {
        text: error.message || 'Unable to load your active waitlist offers.',
      }),
    );
  }
}
renderNavigation();

function getRefundPreview(booking) {
  const eventTime = new Date(booking.event?.startsAt).getTime();
  const now = Date.now();

  if (!Number.isFinite(eventTime) || eventTime <= now) {
    return null;
  }

  const timeUntilEvent = eventTime - now;

  if (timeUntilEvent >= 7 * DAY_MS) {
    return { amountCents: booking.amountCents, percentage: 100 };
  }

  if (timeUntilEvent >= 2 * DAY_MS) {
    return {
      amountCents: Math.floor(booking.amountCents / 2),
      percentage: 50,
    };
  }

  return { amountCents: 0, percentage: 0 };
}

function ticketSection(booking) {
  const output = el('div', { class: 'ticket-code' });
  const button = el('button', {
    type: 'button',
    text: 'Show ticket code',
    onclick: async () => {
      button.disabled = true;
      try {
        const ticket = await getTicket(booking.reference);
        clear(output);
        output.append(
          el('p', { text: 'Show this code to staff at the door:' }),
          el('textarea', { readonly: true, rows: 4, 'aria-label': 'Ticket code', text: ticket.code }),
        );
        // When public/js/qr.js is added, draw the QR image for ticket.code here.
        button.remove();
      } catch (error) {
        status.textContent = error.message || 'Unable to load this ticket.';
        button.disabled = false;
      }
    },
  });
  return [button, output];
}

function displayBooking(booking) {
  const event = booking.event || {};
  const details = [
    el('h2', { text: event.title || 'Event details unavailable' }),
  ];

  const location = [event.venue, event.city].filter(Boolean).join(', ');

  if (location) {
    details.push(el('p', { text: location }));
  }

  if (event.startsAt) {
    details.push(el('p', {
      text: `Event date: ${formatDate(event.startsAt)}`,
    }));
  }

  if (booking.tierName) {
    details.push(el('p', {
      text: `Ticket type: ${booking.tierName}`,
    }));
  }

  details.push(
    el('p', { text: `Quantity: ${booking.quantity}` }),
    el('p', { text: `Amount: ${formatMoney(booking.amountCents)}` }),
    el('p', { text: `Booking reference: ${booking.reference}` }),
  );

  const bookingStatus = booking.status || 'unknown';
  const statusLabels = {
    pending: 'Pending payment',
    paid: 'Paid',
    cancelled: 'Cancelled',
    refunded: 'Refunded',
    checked_in: 'Checked in',
  };

  details.push(
    el('p', {
      class: `booking-status booking-status-${bookingStatus}`,
      text: `Payment status: ${statusLabels[bookingStatus] || bookingStatus}`,
    }),
  );

  if (bookingStatus === 'pending') {
    const cancelButton = el('button', {
      type: 'button',
      text: 'Cancel booking',
      onclick: async () => {
        if (!window.confirm(
          'Are you sure you want to cancel this pending booking? No refund is due because payment has not been completed.',
        )) return;

        cancelButton.disabled = true;
        cancelButton.textContent = 'Cancelling...';

        try {
          await cancelBooking(booking.reference);
          await loadBookings();
loadOffers();
          status.textContent = 'Your booking has been cancelled.';
        } catch (error) {
          status.textContent = error.message || 'Unable to cancel this booking.';
          cancelButton.disabled = false;
          cancelButton.textContent = 'Cancel booking';
        }
      },
    });

    details.push(
      el('p', { text: 'You have not paid for this booking. Cancelling it will release the held seats.' }),
      cancelButton,
    );
  }

  if (bookingStatus === 'paid') {    details.push(...ticketSection(booking));
    const preview = getRefundPreview(booking);

    if (!preview) {
      details.push(el('p', {
        text: 'A refund preview is unavailable because the event date has passed or is invalid.',
      }));
    } else {
      details.push(
        el('p', {
          text: `Estimated refund: ${formatMoney(preview.amountCents)} (${preview.percentage}% of the amount paid).`,
        }),
        el('p', {
          text: 'This is an estimate based on the cancellation policy. The server calculates the final refund when you cancel.',
        }),
      );

      const cancelButton = el('button', {
        type: 'button',
        text: 'Cancel booking',
        onclick: async () => {
          const message = preview.amountCents > 0
            ? `Cancel this booking? Your estimated refund is ${formatMoney(preview.amountCents)} (${preview.percentage}%).`
            : 'Cancel this booking? The cancellation policy provides no refund because the event is less than two days away.';

          if (!window.confirm(message)) return;

          cancelButton.disabled = true;
          cancelButton.textContent = 'Cancelling...';

          try {
            await cancelBooking(booking.reference);
            await loadBookings();
loadOffers();
            status.textContent = 'Your booking cancellation has been processed.';
          } catch (error) {
            status.textContent = error.message || 'Unable to cancel this booking.';
            cancelButton.disabled = false;
            cancelButton.textContent = 'Cancel booking';
          }
        },
      });

      details.push(cancelButton);
    }
  }

  return el('article', { class: 'booking-card' }, details);
}

async function loadBookings() {
  status.textContent = 'Loading your tickets...';
  clear(bookingsContainer);

  try {
    const result = await listMyBookings();
    const bookings = result.bookings || [];

    if (bookings.length === 0) {
      status.textContent = "You haven't booked any tickets yet.";
      bookingsContainer.append(
        el('p', {}, [
          'Ready to find an event? ',
          el('a', { href: '/', text: 'Browse events' }),
        ]),
      );
      return;
    }

    status.textContent = `You have ${bookings.length} booking(s).`;

    for (const booking of bookings) {
      bookingsContainer.append(displayBooking(booking));
    }
  } catch (error) {
    status.textContent =
      error.message || 'Unable to load your tickets. Please try again.';

    bookingsContainer.append(
      el('p', {}, [
        'You may need to ',
        el('a', { href: '/login', text: 'log in' }),
        ' before viewing your tickets.',
      ]),
    );
  }
}

loadBookings();
loadOffers();




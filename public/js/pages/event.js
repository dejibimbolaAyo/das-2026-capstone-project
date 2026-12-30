import * as api from '../api.js';
import { getToken, getUser, clearSession } from '../session.js';
import { el, clear, formatMoney, formatDate } from '../ui.js';

const page = document.querySelector('#page');
const eventId = new URLSearchParams(location.search).get('id');

function showError(message) {
  clear(page);

  page.append(
    el('section', { class: 'event-error-state' }, [
      el('p', { class: 'section-kicker', text: 'SOMETHING WENT WRONG' }),
      el('h1', { text: 'We could not load this event.' }),
      el('p', { role: 'alert', class: 'error', text: message }),
      el('a', { href: '/', class: 'primary', text: 'Explore all events' }),
    ]),
  );
}

function requireAttendee() {
  const token = getToken();
  const user = getUser();

  if (!token || !user) {
    const next = `/event?id=${encodeURIComponent(eventId)}`;
    location.href = `/login?next=${encodeURIComponent(next)}`;
    return false;
  }

  if (user.role !== 'attendee') {
    showError('Only attendee accounts can book tickets. Please log in with an attendee account.');
    return false;
  }

  return true;
}

async function showEvent(notice) {
  clear(page);

  page.append(
    el('p', { role: 'status', class: 'status', text: 'Loading event...' }),
  );

  let event;

  try {
    event = await api.getEvent(eventId);
  } catch (error) {
    showError(
      error.code === 'NOT_FOUND'
        ? 'We could not find that event.'
        : `Could not load the event: ${error.message}`,
    );
    return;
  }

  document.title = `${event.title} | SPIDGE EVENTS`;
  clear(page);

  const hero = el('section', { class: 'event-hero' }, [
    el('div', { class: 'event-hero-copy' }, [
      el('p', { class: 'section-kicker', text: 'YOUR NEXT EXPERIENCE STARTS HERE' }),
      el('h1', { text: event.title }),
      el('p', {
        class: 'event-hero-location',
        text: `${event.city} / ${event.venue}`,
      }),
      el('p', {
        class: 'event-hero-description',
        text: 'Good moments deserve a place on your calendar. Find your ticket and make it happen.',
      }),
      el('a', {
        href: '#event-tickets',
        class: 'primary event-hero-cta',
        text: 'Find your ticket',
      }),
    ]),

    el('div', { class: 'event-art-panel' }, [
      el('div', { class: 'event-art-topline' }, [
        el('span', { text: 'SPIDGE EVENTS' }),
        el('span', { text: 'THE EXPERIENCE' }),
      ]),
      el('div', { class: 'event-art-main' }, [
        el('span', { text: 'MAKE' }),
        el('span', { text: 'ROOM' }),
        el('span', { class: 'event-art-accent', text: 'FOR MORE.' }),
      ]),
      el('div', { class: 'event-art-bottom' }, [
        el('span', { text: 'SHOW UP. FEEL MORE.' }),
        el('span', { text: '01 / SPIDGE' }),
      ]),
    ]),
  ]);

  const eventFacts = el('section', { class: 'event-facts' }, [
    el('div', { class: 'event-fact' }, [
      el('span', { class: 'event-fact-label', text: 'WHEN' }),
      el('strong', { text: formatDate(event.startsAt) }),
    ]),
    el('div', { class: 'event-fact' }, [
      el('span', { class: 'event-fact-label', text: 'CITY' }),
      el('strong', { text: event.city }),
    ]),
    el('div', { class: 'event-fact' }, [
      el('span', { class: 'event-fact-label', text: 'VENUE' }),
      el('strong', { text: event.venue }),
    ]),
  ]);

  const ticketSection = el('section', {
    id: 'event-tickets',
    class: 'event-ticket-section',
  }, [
    el('div', { class: 'event-section-heading' }, [
      el('div', {}, [
        el('p', { class: 'section-kicker', text: 'MAKE IT OFFICIAL' }),
        el('h2', { text: 'Choose your ticket.' }),
      ]),
      el('p', {
        class: 'event-section-note',
        text: 'Pick the ticket that works for you. Your next experience is one booking away.',
      }),
    ]),
    el('ul', {
      class: 'tier-list event-ticket-list',
    }, event.tiers.map((tier) => tierRow(event, tier))),
  ]);

  const checkout = el('section', {
    id: 'checkout',
    class: 'checkout-panel',
    'aria-live': 'polite',
  });

  page.append(
    el('p', { class: 'event-breadcrumb' }, [
      el('a', { href: '/', text: 'Explore' }),
      el('span', { text: '/' }),
      el('span', { text: 'Event details' }),
    ]),
    hero,
    eventFacts,
    el('p', {
      role: 'alert',
      class: 'error event-notice',
      id: 'notice',
      text: notice ?? '',
    }),
    ticketSection,
    checkout,
  );
}

function tierRow(event, tier) {
  const soldOut = tier.seatsLeft === 0;
  const max = Math.min(10, tier.seatsLeft);
  const inputId = `qty-${tier.id}`;
  const message = el('p', {
    role: 'alert',
    class: 'error',
    text: '',
  });

  const input = el('input', {
    id: inputId,
    name: 'quantity',
    type: 'number',
    min: 1,
    max,
    value: 1,
    disabled: soldOut,
  });

  const button = el('button', {
    type: 'submit',
    class: 'primary tier-book-button',
    disabled: soldOut,
    text: soldOut ? 'Sold out' : 'Book ticket',
  });

  const form = el('form', { class: 'tier-form' }, [
    el('label', { for: inputId, text: 'QUANTITY' }),
    input,
    button,
  ]);

  form.addEventListener('submit', async (submitEvent) => {
    submitEvent.preventDefault();

    if (!requireAttendee()) return;

    const quantity = Number(input.value);

    if (!Number.isInteger(quantity) || quantity < 1 || quantity > max) {
      message.textContent = `Choose between 1 and ${max} tickets.`;
      return;
    }

    message.textContent = '';
    button.disabled = true;
    button.textContent = 'Creating booking...';

    try {
      const booking = await api.createBooking({
        tierId: tier.id,
        quantity,
      });

      showCheckout(event, tier, booking);
    } catch (error) {
      if (error.status === 401) {
        clearSession();
        const next = `/event?id=${encodeURIComponent(eventId)}`;
        location.assign(`/login?next=${encodeURIComponent(next)}`);
        return;
      }

      if (error.code === 'SOLD_OUT') {
        await showEvent(`${error.message}. The event has been refreshed.`);
      } else {
        message.textContent = error.message;
        button.disabled = false;
        button.textContent = 'Book ticket';
      }
    }
  });

  return el('li', { class: 'tier event-ticket' }, [
    el('div', { class: 'tier-info' }, [
      el('span', { class: 'event-ticket-number', text: 'SP / TICKET' }),
      el('h3', { text: tier.name }),
      el('p', {
        class: 'price',
        text: formatMoney(tier.priceCents),
      }),
      soldOut
        ? el('p', {
            class: 'badge badge-soldout',
            text: 'Sold out',
          })
        : el('p', {
            class: 'meta event-seats',
            text: `${tier.seatsLeft} seats available`,
          }),
    ]),
    form,
    message,
  ]);
}

function showCheckout(event, tier, booking) {
  const checkout = document.querySelector('#checkout');
  clear(checkout);

  const errorBox = el('p', {
    role: 'alert',
    class: 'error',
    text: '',
  });

  const select = el('select', {
    id: 'payment-result',
    name: 'payment-result',
  }, [
    el('option', {
      value: 'tok_success',
      text: 'Test payment that succeeds',
    }),
    el('option', {
      value: 'tok_declined',
      text: 'Test payment that is declined',
    }),
  ]);

  const payButton = el('button', {
    type: 'submit',
    class: 'primary',
    text: `Pay ${formatMoney(booking.amountCents)}`,
  });

  const form = el('form', { class: 'pay-form' }, [
    el('label', {
      for: 'payment-result',
      text: 'PAYMENT SIMULATION — TEST ONLY',
    }),
    select,
    payButton,
  ]);

  form.addEventListener('submit', async (submitEvent) => {
    submitEvent.preventDefault();

    if (!requireAttendee()) return;

    errorBox.textContent = '';
    payButton.disabled = true;
    payButton.textContent = 'Processing payment...';

    try {
      const paid = await api.pay(booking.reference, select.value);
      showConfirmation(event, tier, paid);
    } catch (error) {
      errorBox.textContent =
        error.code === 'PAYMENT_DECLINED'
          ? 'The test payment was declined. You can try again.'
          : `Payment failed: ${error.message}`;

      payButton.disabled = false;
      payButton.textContent = `Pay ${formatMoney(booking.amountCents)}`;
    }
  });

  checkout.append(
    el('p', { class: 'section-kicker', text: 'ONE LAST STEP' }),
    el('h2', { text: 'Complete your booking.' }),
    el('p', {
      class: 'checkout-summary',
      text: `${booking.quantity} × ${tier.name} for ${event.title}`,
    }),
    el('p', {
      class: 'checkout-total',
      text: `Total ${formatMoney(booking.amountCents)}`,
    }),
    el('p', {
      class: 'meta',
      text: `Booking reference: ${booking.reference}`,
    }),
    el('p', {
      class: 'meta',
      text: 'This is a test payment flow. No real card details are collected.',
    }),
    form,
    errorBox,
  );

  checkout.scrollIntoView({ behavior: 'smooth' });
}

function showConfirmation(event, tier, booking) {
  clear(page);

  page.append(
    el('section', { class: 'event-confirmation' }, [
      el('p', { class: 'section-kicker', text: 'SPIDGE EVENTS / CONFIRMED' }),
      el('h1', { text: 'You are booked!' }),
      el('p', {
        class: 'checkout-summary',
        text: `${booking.quantity} × ${tier.name} for ${event.title}`,
      }),
      el('p', {
        class: 'checkout-total',
        text: `Paid ${formatMoney(booking.amountCents)}`,
      }),
      el('p', {
        class: 'meta',
        text: `Booking reference: ${booking.reference}`,
      }),
      el('p', {
        class: 'event-confirmation-note',
        text: 'Your next experience is waiting. Keep your booking reference safe.',
      }),
      el('div', { class: 'event-confirmation-actions' }, [
        el('a', {
          href: '/tickets',
          class: 'primary',
          text: 'View my tickets',
        }),
        el('a', {
          href: '/',
          class: 'secondary-link',
          text: 'Explore more events',
        }),
      ]),
    ]),
  );
}

if (!eventId) {
  showError('No event was chosen.');
} else {
  showEvent();
}


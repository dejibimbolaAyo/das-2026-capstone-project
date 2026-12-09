import { createBooking, getEvent, joinWaitlist, pay } from '../api.js';
import { el, formatPrice } from '../ui.js';

const app = document.querySelector('#app');
let currentEvent;
let countdownInterval;

function safeErrorMessage(error) {
  if (error?.code === 'PAYMENT_DECLINED') return 'The card was declined. Try another card.';
  if (error?.code === 'SOLD_OUT') return 'Those tickets are no longer available. Please choose another quantity.';
  if (error?.code === 'VALIDATION') return 'Check the information and try again.';
  if (error?.code === 'NOT_FOUND') return 'This event or booking could not be found.';
  if (error?.code === 'UNAUTHENTICATED') return 'Sign in as an attendee to book or join the waitlist.';
  if (error?.code === 'BOOKING_EXPIRED') return 'This booking hold has expired. Please choose tickets again.';
  if (error?.code === 'INVALID_STATE' || error?.code === 'INVALID_TRANSITION') {
    return 'This booking cannot be completed in its current state.';
  }
  return 'Something went wrong. Please try again.';
}

function displayDate(value) {
  return new Intl.DateTimeFormat('en-NG', {
    dateStyle: 'full',
    timeStyle: 'short',
  }).format(new Date(value));
}

function tierCard(tier) {
  const soldOut = tier.seatsLeft === 0;
  const maximum = soldOut ? 10 : Math.min(10, tier.seatsLeft);
  const quantityId = `quantity-${tier.id}`;
  const formMessage = el('p', {
    className: 'form-message',
    role: 'alert',
    'aria-live': 'polite',
  });
  const quantity = el('input', {
    id: quantityId,
    name: 'quantity',
    type: 'number',
    min: '1',
    max: String(maximum),
    step: '1',
    value: '1',
    required: true,
    inputMode: 'numeric',
    onInput: (event) => {
      if (Number(event.currentTarget.value) > maximum) {
        event.currentTarget.value = String(maximum);
      }
    },
  });

  const form = el(
    'form',
    {
      className: 'booking-form',
      onSubmit: async (event) => {
        event.preventDefault();
        formMessage.textContent = '';
        try {
          if (soldOut) {
            const entry = await joinWaitlist(tier.id, Number(quantity.value));
            formMessage.textContent = `You joined the waitlist at position ${entry.position}.`;
          } else {
            const booking = await createBooking(tier.id, Number(quantity.value));
            currentEvent = await getEvent(currentEvent.id);
            renderEventPage();
            showCheckout(booking);
          }
        } catch (error) {
          formMessage.textContent = safeErrorMessage(error);
        }
      },
    },
    el('div', { className: 'field' }, el('label', { htmlFor: quantityId }, 'Tickets'), quantity),
    el(
      'button',
      { type: 'submit' },
      soldOut ? 'Join waitlist' : 'Book',
    ),
    formMessage,
  );

  return el(
    'article',
    { className: `tier-card${soldOut ? ' sold-out' : ''}` },
    el('h3', {}, tier.name),
    el('p', { className: 'price-value' }, tier.priceCents === 0 ? 'Free' : formatPrice(tier.priceCents)),
    el('p', {}, `${tier.seatsLeft} seats left`),
    soldOut ? el('span', { className: 'sold-out-badge' }, 'Sold out') : null,
    form,
  );
}

function renderEventPage() {
  const details = el(
    'article',
    { className: 'event-detail' },
    el('a', { className: 'back-link', href: '/' }, '← Browse all events'),
    el('h1', { className: 'page-heading' }, currentEvent.title),
    el(
      'div',
      { className: 'event-meta' },
      el('span', {}, currentEvent.city),
      el('span', {}, currentEvent.venue),
      el('span', {}, displayDate(currentEvent.startsAt)),
    ),
    el('h2', {}, 'Choose your tickets'),
    el(
      'section',
      { className: 'tier-list', 'aria-label': 'Ticket tiers' },
      ...currentEvent.tiers.map(tierCard),
    ),
  );
  app.replaceChildren(details);
  app.setAttribute('aria-busy', 'false');
}

function showCheckout(booking) {
  if (countdownInterval) clearInterval(countdownInterval);

  const deadline = Date.now() + 15 * 60 * 1000;
  const countdown = el('p', {
    className: 'countdown',
    role: 'timer',
    'aria-label': 'Time remaining to complete checkout',
  });
  const holdMessage = el('p', { className: 'muted', role: 'status' });
  const paymentMessage = el('p', {
    className: 'form-message',
    role: 'alert',
    'aria-live': 'polite',
  });
  const numberId = 'card-number';
  const expiryId = 'card-expiry';
  const cvvId = 'card-cvv';
  const cardNumber = el('input', {
    id: numberId,
    name: 'cardNumber',
    type: 'text',
    inputMode: 'numeric',
    autocomplete: 'cc-number',
    pattern: '[0-9 ]{12,23}',
    maxlength: 23,
    required: true,
  });
  const expiry = el('input', {
    id: expiryId,
    name: 'expiry',
    type: 'text',
    inputMode: 'numeric',
    autocomplete: 'cc-exp',
    placeholder: 'MM/YY',
    pattern: '(0[1-9]|1[0-2])/[0-9]{2}',
    maxlength: 5,
    required: true,
  });
  const cvv = el('input', {
    id: cvvId,
    name: 'cvv',
    type: 'password',
    inputMode: 'numeric',
    autocomplete: 'cc-csc',
    pattern: '[0-9]{3,4}',
    maxlength: 4,
    required: true,
  });
  const payButton = el('button', { type: 'submit' }, 'Pay');
  const paymentForm = el(
    'form',
    {
      className: 'payment-form',
      onSubmit: async (event) => {
        event.preventDefault();
        paymentMessage.textContent = '';
        payButton.disabled = true;
        const digits = cardNumber.value.replace(/\s/g, '');
        const paymentToken = digits.endsWith('0002') ? 'tok_declined' : 'tok_success';

        try {
          const paidBooking = await pay(booking.reference, paymentToken);
          clearInterval(countdownInterval);
          panel.replaceChildren(
            el(
              'div',
              { className: 'success-message', role: 'status', 'aria-live': 'polite' },
              el('h2', {}, 'Payment confirmed'),
              el('p', {}, `Booking ${paidBooking.reference} is now paid.`),
              el('p', {}, `Paid: ${formatPrice(paidBooking.amountCents)}`),
              el('a', { href: '/' }, 'Browse more events'),
            ),
          );
        } catch (error) {
          paymentMessage.textContent = safeErrorMessage(error);
          payButton.disabled = false;
        }
      },
    },
    el(
      'p',
      { className: 'muted' },
      'Demo only: card details stay in this page. Use a number ending in 0002 to simulate a decline.',
    ),
    el(
      'div',
      { className: 'card-fields' },
      el('div', { className: 'field' }, el('label', { htmlFor: numberId }, 'Card number'), cardNumber),
      el('div', { className: 'field' }, el('label', { htmlFor: expiryId }, 'Expiry (MM/YY)'), expiry),
      el('div', { className: 'field' }, el('label', { htmlFor: cvvId }, 'CVV'), cvv),
    ),
    paymentMessage,
    payButton,
  );
  const panel = el(
    'section',
    { className: 'checkout-panel', 'aria-labelledby': 'checkout-title' },
    el('h2', { id: 'checkout-title' }, 'Checkout'),
    el(
      'div',
      { className: 'checkout-summary' },
      el('p', {}, `Booking reference: ${booking.reference}`),
      el('p', {}, `Amount: ${formatPrice(booking.amountCents)}`),
      el('p', {}, 'Seats are held for:'),
      countdown,
      holdMessage,
    ),
    paymentForm,
  );

  function updateCountdown() {
    const secondsLeft = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    const minutes = Math.floor(secondsLeft / 60);
    const seconds = secondsLeft % 60;
    countdown.textContent = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    if (secondsLeft === 0) {
      clearInterval(countdownInterval);
      holdMessage.textContent = 'The checkout hold has expired. Please choose tickets again.';
      payButton.disabled = true;
    }
  }

  updateCountdown();
  countdownInterval = setInterval(updateCountdown, 1000);
  app.append(panel);
  panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function loadEvent() {
  const eventId = new URLSearchParams(window.location.search).get('id');
  if (!eventId) {
    app.replaceChildren(el('p', { className: 'notice', role: 'alert' }, 'Choose an event from the browse page first.'));
    app.setAttribute('aria-busy', 'false');
    return;
  }

  try {
    currentEvent = await getEvent(eventId);
    renderEventPage();
  } catch (error) {
    app.replaceChildren(el('p', { className: 'notice', role: 'alert' }, safeErrorMessage(error)));
    app.setAttribute('aria-busy', 'false');
  }
}

loadEvent();

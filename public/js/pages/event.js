import * as api from '../api.js';
import { renderNav } from '../nav.js';
import { loadSession } from '../session.js';
import { el, clear, formatMoney, formatDate, formatCountdown } from '../ui.js';

function seatsPill(left) {
  if (left === 0) return el('span', { class: 'pill pill-grey', text: 'Sold out' });
  if (left <= 5) return el('span', { class: 'pill pill-orange', text: `Only ${left} left` });
  return el('span', { class: 'pill pill-green', text: 'On sale' });
}

renderNav();

const page = document.querySelector('#page');
const params = new URLSearchParams(location.search);
const eventId = params.get('id');
const resumeReference = params.get('booking'); // from "Pay now" on My tickets, or an accepted waitlist offer
const user = loadSession()?.user ?? null;
let countdownTimer = null;

function showError(message) {
  clear(page);
  page.append(
    el('p', { role: 'alert', class: 'error', text: message }),
    el('p', {}, [el('a', { href: '/', text: 'Back to all events' })]),
  );
}

async function showEvent(notice) {
  clearInterval(countdownTimer);
  clear(page);
  page.append(el('p', { role: 'status', class: 'status', text: 'Loading…' }));
  let event;
  try {
    event = await api.getEvent(eventId);
  } catch (error) {
    showError(error.code === 'NOT_FOUND' ? 'We could not find that event.' : `Could not load the event: ${error.message}`);
    return;
  }
  document.title = `${event.title} | Gatepass`;
  clear(page);
  const ended = new Date(event.startsAt).getTime() <= Date.now(); // the server refuses bookings then too
  const fact = (label, value) => el('div', { class: 'fact' }, [el('span', { class: 'fact-label', text: label }), el('b', { text: value })]);
  page.append(
    el('a', { class: 'back-link', href: '/', text: '← All events' }),
    el('div', { class: 'event-head' }, [
      el('div', { id: 'seats-pill' }, [ended ? el('span', { class: 'pill pill-grey', text: 'Ended' }) : seatsPill(event.seatsLeft)]),
      el('h1', { text: event.title }),
      el('p', { class: 'meta', text: `${formatDate(event.startsAt)} · ${[event.venue, event.city].filter(Boolean).join(', ')}` }),
    ]),
    el('p', { role: 'alert', class: 'error', id: 'notice', text: notice ?? '' }),
    el('div', { class: 'event-layout' }, [
      el('div', { class: 'event-main' }, [
        el('div', { class: 'facts' }, [
          fact('When', formatDate(event.startsAt)),
          fact('Where', [event.venue, event.city].filter(Boolean).join(', ')),
          fact('Refund policy', '100% until 7 days before, 50% until 2 days before'),
          fact('Entry', 'QR ticket scanned at the gate'),
        ]),
      ]),
      el('aside', { class: 'event-aside', 'aria-label': 'Tickets' }, [
        el('h2', { text: 'Choose tickets' }),
        ended
          ? el('p', { class: 'status', text: 'This event has already started, so tickets are no longer on sale.' })
          : event.tiers.length === 0
            ? el('p', { class: 'status', text: 'No tickets are on sale yet.' })
            : el('ul', { class: 'tier-list' }, event.tiers.map((tier) => tierRow(event, tier))),
        ended ? null : el('p', { class: 'hint', text: 'Your seats are held for 10 minutes once you book.' }),
      ]),
    ]),
    el('section', { id: 'checkout', 'aria-live': 'polite' }),
  );

  if (resumeReference && user?.role === 'attendee') resumeCheckout(event);
}

// Pick up a pending booking (the seats are already held) and go straight to paying.
async function resumeCheckout(event) {
  try {
    const booking = await api.getBooking(resumeReference);
    const tier = event.tiers.find((t) => t.id === booking.tierId);
    if (booking.status === 'pending' && tier) showCheckout(event, tier, booking);
  } catch (error) {
    document.querySelector('#notice').textContent = `Could not open that booking: ${error.message}`;
  }
}

// Re-read the event so the "N left" badges match what the booking just changed.
async function refreshSeats() {
  try {
    const fresh = await api.getEvent(eventId);
    const tiers = document.querySelector('.tier-list');
    const pill = document.querySelector('#seats-pill');
    if (tiers) tiers.replaceChildren(...fresh.tiers.map((tier) => tierRow(fresh, tier)));
    if (pill) pill.replaceChildren(seatsPill(fresh.seatsLeft));
  } catch {
    // Leave the page as it is; the next full load shows the real numbers.
  }
}

// What the right-hand side of a tier shows depends on who is looking.
function tierActions(event, tier, max) {
  const soldOut = tier.seatsLeft === 0;
  const message = el('p', { role: 'alert', class: 'error', text: '' });

  if (!user) {
    const next = encodeURIComponent(`/event?id=${event.id}`);
    return [el('p', {}, [el('a', { href: `/login?next=${next}`, text: 'Log in to book' })])];
  }
  if (user.role !== 'attendee') {
    return [el('p', { class: 'meta', text: 'Only attendee accounts can book.' })];
  }

  if (soldOut) {
    const note = el('p', { class: 'status', role: 'status', text: '' });
    const join = el('button', {
      type: 'button',
      text: 'Join waitlist',
      onclick: async () => {
        message.textContent = '';
        try {
          const entry = await api.joinWaitlist(tier.id, 1);
          join.disabled = true;
          note.textContent = `You are number ${entry.position} in line. Offers appear under My tickets.`;
        } catch (error) {
          message.textContent =
            error.code === 'ALREADY_ON_WAITLIST' ? 'You are already on the waitlist for this tier.'
              : error.code === 'NOT_SOLD_OUT' ? 'A seat just became free. Refresh the page and book it.'
                : error.message;
        }
      },
    });
    return [join, note, message];
  }

  const inputId = `qty-${tier.id}`;
  const input = el('input', { id: inputId, name: 'quantity', type: 'number', min: 1, max, value: 1 });
  const button = el('button', { type: 'submit', class: 'primary', text: 'Book' });
  const form = el('form', { class: 'tier-form' }, [el('label', { for: inputId, text: 'Quantity' }), input, button]);

  form.addEventListener('submit', async (submitEvent) => {
    submitEvent.preventDefault();
    const quantity = Number(input.value);
    // Never trust the picker's max: people can type past it.
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > max) {
      message.textContent = `Choose between 1 and ${max} tickets.`;
      return;
    }
    message.textContent = '';
    button.disabled = true;
    try {
      const booking = await api.createBooking({ tierId: tier.id, quantity });
      showCheckout(event, tier, booking);
      refreshSeats(); // the seats just held are no longer "left"
    } catch (error) {
      if (error.code === 'SOLD_OUT') {
        // The page was out of date. Reload so it shows the real numbers.
        showEvent(`${error.message}. The page has been refreshed.`);
      } else {
        message.textContent = error.message;
        button.disabled = false;
      }
    }
  });
  return [form, message];
}

function tierRow(event, tier) {
  const soldOut = tier.seatsLeft === 0;
  const max = Math.min(10, tier.seatsLeft);
  return el('li', { class: 'tier' }, [
    el('div', { class: 'tier-top' }, [el('h3', { text: tier.name }), el('span', { class: 'price', text: formatMoney(tier.priceCents) })]),
    soldOut
      ? el('span', { class: 'pill pill-grey', text: 'Sold out' })
      : el('span', { class: `pill ${tier.seatsLeft <= 5 ? 'pill-orange' : 'pill-grey'}`, text: `${tier.seatsLeft} left` }),
    el('div', { class: 'tier-actions' }, tierActions(event, tier, max)),
  ]);
}

function showCheckout(event, tier, booking) {
  clearInterval(countdownTimer);
  const checkout = document.querySelector('#checkout');
  clear(checkout);

  const timer = el('p', { class: 'countdown', role: 'timer', text: '' });
  const errorBox = el('p', { role: 'alert', class: 'error', text: '' });
  const select = el('select', { id: 'card', name: 'card' }, [
    el('option', { value: 'tok_success', text: 'Test card that works' }),
    el('option', { value: 'tok_declined', text: 'Test card that is declined' }),
  ]);
  const payButton = el('button', { type: 'submit', class: 'primary', text: `Pay ${formatMoney(booking.amountCents)}` });

  const form = el('form', { class: 'pay-form' }, [
    el('div', { class: 'field' }, [el('label', { for: 'card', text: 'Payment method' }), select]),
    payButton,
  ]);

  // Count down to a fixed time, so a sleeping tab still shows the right number.
  const holdUntil = new Date(booking.holdUntil).getTime();
  let expired = false;
  function tick() {
    const seconds = Math.ceil((holdUntil - Date.now()) / 1000);
    if (seconds <= 0) {
      expired = true;
      clearInterval(countdownTimer);
      timer.textContent = 'Your hold has ended.';
      payButton.disabled = true;
      errorBox.textContent = 'The seats are no longer held. Please start again.';
      checkout.append(el('p', {}, [el('a', { href: `/event?id=${encodeURIComponent(event.id)}`, text: 'Start again' })]));
      return;
    }
    timer.textContent = `Seats held for ${formatCountdown(seconds)}`;
  }
  tick();
  countdownTimer = setInterval(tick, 1000);

  form.addEventListener('submit', async (submitEvent) => {
    submitEvent.preventDefault();
    if (expired) return;
    errorBox.textContent = '';
    payButton.disabled = true;
    try {
      const paid = await api.pay(booking.reference, select.value);
      clearInterval(countdownTimer);
      showConfirmation(event, tier, paid);
    } catch (error) {
      if (error.code === 'BOOKING_EXPIRED') {
        errorBox.textContent = 'This booking expired. Please book again.';
      } else {
        errorBox.textContent =
          error.code === 'PAYMENT_DECLINED' ? 'Your card was declined. You can try again.' : `Payment failed: ${error.message}`;
        payButton.disabled = false; // the booking stays pending, so the user can retry
      }
    }
  });

  checkout.append(
    el('h2', { text: 'Checkout' }),
    el('p', { text: `${booking.quantity} × ${tier.name} for ${event.title}` }),
    el('p', { class: 'price', text: `Total ${formatMoney(booking.amountCents)}` }),
    el('p', { class: 'meta', text: `Booking reference ${booking.reference}` }),
    timer,
    el('p', { class: 'simulated', text: 'Simulated payment. No real money moves. Choose the declined test card to see a failure.' }),
    form,
    errorBox,
  );
  checkout.scrollIntoView({ behavior: 'smooth' });
}

function showConfirmation(event, tier, booking) {
  clear(page);
  page.append(
    el('h1', { text: 'You are booked' }),
    el('div', { class: 'panel' }, [
      el('p', { text: `${booking.quantity} × ${tier.name} for ${event.title}` }),
      el('p', { class: 'price', text: `Paid ${formatMoney(booking.amountCents)}` }),
      el('p', { class: 'meta', text: `Reference ${booking.reference}` }),
      el('div', { class: 'actions' }, [
        el('a', { class: 'button primary', href: '/tickets', text: 'See my ticket and QR code' }),
        el('a', { class: 'button', href: '/', text: 'Back to all events' }),
      ]),
    ]),
  );
}

if (!eventId) {
  showError('No event was chosen.');
} else {
  showEvent();
}

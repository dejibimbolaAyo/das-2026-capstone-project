import * as api from '../api.js';
import { requireRole } from '../nav.js';
import { qrSvg } from '../qrSvg.js';
import { el, clear, formatMoney, formatDate, formatCountdown, message } from '../ui.js';

const bookingsList = document.querySelector('#bookings');
const offersBox = document.querySelector('#offers');
const status = document.querySelector('#status');
let timers = [];

// ---- one booking ----

function qrBlock(booking) {
  const box = el('div', { class: 'qr-box' });
  const button = el('button', { type: 'button', 'aria-expanded': 'false', text: 'Show QR code' });
  let open = false;
  button.addEventListener('click', async () => {
    open = !open;
    button.setAttribute('aria-expanded', String(open));
    button.textContent = open ? 'Hide QR code' : 'Show QR code';
    clear(box);
    if (!open) return;
    box.append(el('p', { class: 'status', role: 'status', text: 'Loading your QR code…' }));
    try {
      const { code } = await api.getTicket(booking.reference);
      clear(box);
      box.append(
        qrSvg(code, { label: `QR code for booking ${booking.reference}` }),
        el('p', { class: 'meta', text: 'Signed ticket. Show this at the gate. It scans once, so do not share a photo of it.' }),
      );
    } catch (error) {
      clear(box);
      box.append(el('p', { role: 'alert', class: 'error', text: `Could not load the QR code. ${error.message}` }));
    }
  });
  return el('div', {}, [button, box]);
}

function cancelBlock(booking) {
  const box = el('div', { class: 'cancel-box' });
  const error = message('error');
  const button = el('button', { type: 'button', class: 'danger', text: 'Cancel booking' });

  button.addEventListener('click', async () => {
    error.textContent = '';
    clear(box);
    try {
      // Show the refund BEFORE the person confirms.
      const preview = await api.refundPreview(booking.reference);
      const text =
        preview.status === 'pending'
          ? 'Cancel this unpaid booking? Your seats are released.'
          : preview.refundCents > 0
            ? `Cancelling refunds ${formatMoney(preview.refundCents)} (${preview.percent}% of ${formatMoney(preview.amountCents)}).`
            : preview.percent > 0
              ? 'This ticket was free, so there is nothing to refund. Cancelling gives the seat back.'
              : 'Cancelling now gives no refund, because the event is less than 2 days away.';
      const confirm = el('button', {
        type: 'button',
        class: 'danger',
        text: 'Yes, cancel',
        onclick: async () => {
          confirm.disabled = true;
          try {
            await api.cancelBooking(booking.reference);
            load();
          } catch (failure) {
            error.textContent = failure.message;
            confirm.disabled = false;
          }
        },
      });
      box.append(
        el('p', { role: 'status', text: text }),
        confirm,
        el('button', { type: 'button', text: 'Keep my booking', onclick: () => clear(box) }),
      );
    } catch (failure) {
      error.textContent = failure.message;
    }
  });
  return el('div', {}, [button, box, error]);
}

function bookingItem(b) {
  const actions = [];
  if (b.status === 'pending') {
    actions.push(el('a', { class: 'button primary', href: `/event?id=${encodeURIComponent(b.eventId)}&booking=${encodeURIComponent(b.reference)}`, text: 'Pay now' }));
  }
  if (b.status === 'paid' || b.status === 'checked_in') actions.push(qrBlock(b));
  if (b.status === 'pending' || b.status === 'paid') actions.push(cancelBlock(b));

  return el('li', { class: 'card' }, [
    el('div', { class: 'row' }, [
      el('h2', { text: b.event?.title ?? 'Event' }),
      el('span', { class: `badge badge-${b.status}`, text: b.status.replace('_', ' ') }),
    ]),
    el('p', { class: 'meta', text: `${[b.event?.venue, b.event?.city].filter(Boolean).join(', ')} · ${b.event ? formatDate(b.event.startsAt) : ''}` }),
    el('p', { text: `${b.quantity} × ${b.tierName ?? 'ticket'} · ${formatMoney(b.amountCents)}` }),
    el('p', { class: 'meta' }, ['Reference ', el('span', { class: 'ref', text: b.reference })]),
    b.refundCents > 0 ? el('p', { text: `Refunded ${formatMoney(b.refundCents)}` }) : null,
    b.checkedInAt ? el('p', { class: 'meta', text: `Checked in ${formatDate(b.checkedInAt)}` }) : null,
    el('div', { class: 'actions' }, actions),
  ]);
}

// ---- waitlist ----

function offerItem(entry) {
  const text = el('p', { role: entry.status === 'offered' ? 'timer' : 'status', text: '' });
  const error = message('error');
  const item = el('li', { class: 'card' }, [
    el('h3', { text: entry.event?.title ?? 'Event' }),
    el('p', { class: 'meta', text: `${entry.quantity} × ${entry.tierName}` }),
    text,
    error,
  ]);

  if (entry.status === 'waiting') {
    text.textContent = `You are number ${entry.position} in line.`;
    return item;
  }

  const deadline = new Date(entry.offerExpiresAt).getTime();
  const accept = el('button', { type: 'button', class: 'primary', text: 'Accept the seat' });
  accept.addEventListener('click', async () => {
    accept.disabled = true;
    try {
      const booking = await api.acceptOffer(entry.id);
      // The seats are held. Go straight to paying for them.
      location.href = `/event?id=${encodeURIComponent(entry.event.id)}&booking=${encodeURIComponent(booking.reference)}`;
    } catch (failure) {
      error.textContent = failure.code === 'OFFER_EXPIRED' ? 'Too late: this offer has expired and passed to the next person.' : failure.message;
      load();
    }
  });
  const tick = () => {
    const seconds = Math.ceil((deadline - Date.now()) / 1000);
    if (seconds <= 0) {
      text.textContent = 'This offer has run out.';
      accept.disabled = true;
      return;
    }
    text.textContent = `A seat is held for you for ${formatCountdown(seconds)}.`;
  };
  tick();
  timers.push(setInterval(tick, 1000));
  item.append(accept);
  return item;
}

// ---- load ----

async function load() {
  timers.forEach(clearInterval);
  timers = [];
  try {
    const [bookings, entries] = await Promise.all([api.listMyBookings(), api.listMyWaitlist()]);
    clear(bookingsList);
    clear(offersBox);
    if (entries.length > 0) {
      offersBox.append(el('h2', { class: 'section-title', text: 'A seat opened up, or you are waiting' }), el('ul', { class: 'stack' }, entries.map(offerItem)));
    }
    status.replaceChildren(...(bookings.length === 0 ? ['You have no tickets yet. ', el('a', { href: '/', text: 'Find an event' })] : []));
    bookingsList.append(...bookings.map(bookingItem));
  } catch (error) {
    status.textContent = `Could not load your tickets. ${error.message}`;
  }
}

if (requireRole('attendee')) load();

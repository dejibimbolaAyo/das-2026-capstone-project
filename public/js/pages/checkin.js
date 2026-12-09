import { checkInTicket, getCurrentUser, listEvents } from '../api.js';
import { clearSession } from '../session.js';
import { el } from '../ui.js';

const app = document.querySelector('#app');

function showMessage(message, isError = false) {
  result.textContent = message;
  result.className = isError ? 'form-message' : 'success-message';
}

const result = el('p', { className: 'form-message', role: 'status', 'aria-live': 'polite' });
const eventId = el('select', { id: 'checkin-event-id', name: 'eventId', required: true });
const code = el('textarea', {
  id: 'checkin-code',
  name: 'code',
  rows: 4,
  required: true,
  autocomplete: 'off',
  spellcheck: false,
});
const video = el('video', {
  className: 'scanner-video',
  hidden: true,
  muted: true,
  playsInline: true,
  'aria-label': 'Camera view for scanning a ticket QR code',
});
let cameraStream;
let scanTimeout;
let scanning = false;

function stopCamera() {
  scanning = false;
  clearTimeout(scanTimeout);
  for (const track of cameraStream?.getTracks() ?? []) track.stop();
  cameraStream = undefined;
  video.srcObject = null;
  video.hidden = true;
}

async function startCamera() {
  if (!('BarcodeDetector' in window) || !navigator.mediaDevices?.getUserMedia) {
    showMessage('Camera scanning is not supported in this browser. Paste the code instead.', true);
    return;
  }

  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    });
    video.srcObject = cameraStream;
    video.hidden = false;
    await video.play();
    const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
    scanning = true;
    showMessage('Point the camera at a ticket QR code.');

    const scanFrame = async () => {
      if (!scanning) return;
      try {
        const [detected] = await detector.detect(video);
        if (detected?.rawValue) {
          code.value = detected.rawValue;
          stopCamera();
          showMessage('Code scanned. Confirm the event id, then check in.');
          return;
        }
        scanTimeout = setTimeout(scanFrame, 250);
      } catch {
        stopCamera();
        showMessage('The camera could not read a QR code. Paste the code instead.', true);
      }
    };
    void scanFrame();
  } catch {
    stopCamera();
    showMessage('Camera access failed. Paste the code instead.', true);
  }
}

const form = el(
  'form',
  {
    className: 'stack-form',
    onSubmit: async (event) => {
      event.preventDefault();
      const submit = form.querySelector('button[type="submit"]');
      submit.disabled = true;
      showMessage('Checking ticket...');
      try {
        const checkedIn = await checkInTicket(code.value.trim(), eventId.value.trim());
        showMessage(`Admitted ${checkedIn.reference} at ${new Date(checkedIn.checkedInAt).toLocaleString()}.`);
        code.value = '';
      } catch (error) {
        if (error.code === 'DUPLICATE') showMessage(error.message, true);
        else if (error.code === 'INVALID') showMessage('This ticket code is invalid or belongs to a different event.', true);
        else if (error.code === 'INVALID_STATE') showMessage('This booking is cancelled, refunded, or not yet paid.', true);
        else if (error.code === 'RATE_LIMITED') showMessage('Too many check-in attempts. Wait a moment and try again.', true);
        else if (error.code === 'FORBIDDEN') showMessage('Only staff accounts can check in tickets.', true);
        else showMessage('The ticket could not be checked in. Please try again.', true);
      } finally {
        submit.disabled = false;
      }
    },
  },
  el('div', { className: 'field' }, el('label', { htmlFor: 'checkin-event-id' }, 'Event to check in'), eventId),
  el('div', { className: 'field' }, el('label', { htmlFor: 'checkin-code' }, 'Ticket code'), code),
  el('div', { className: 'scanner-actions' },
    el('button', { type: 'button', onClick: startCamera }, 'Scan with camera'),
    el('button', { type: 'button', onClick: stopCamera }, 'Stop camera'),
  ),
  video,
  el('button', { type: 'submit' }, 'Check in attendee'),
  result,
);

async function loadCheckinPage() {
  app.setAttribute('aria-busy', 'true');
  try {
    const user = await getCurrentUser();
    if (user.role !== 'staff') {
      app.replaceChildren(
        el('h1', { className: 'page-heading' }, 'Staff check-in'),
        el('p', { className: 'notice', role: 'alert' }, 'This page is only available to staff accounts.'),
        el('a', { href: '/login.html' }, 'Sign in as staff'),
      );
      return;
    }
    const { events } = await listEvents();
    eventId.replaceChildren(
      el('option', { value: '', disabled: true, selected: true }, 'Select an event'),
      ...events.map((event) => el('option', { value: event.id }, `${event.title} — ${event.city}`)),
    );
    if (events.length === 0) {
      showMessage('There are no published events to check in yet.', true);
    }
    app.replaceChildren(
      el('h1', { className: 'page-heading' }, 'Staff check-in'),
      el('p', { className: 'lead' }, 'Paste a ticket code or scan its QR code, then choose the event.'),
      el('section', { className: 'event-detail' }, form),
    );
  } catch (error) {
    if (error.code === 'UNAUTHENTICATED') {
      clearSession();
      app.replaceChildren(
        el('h1', { className: 'page-heading' }, 'Staff check-in'),
        el('p', { className: 'notice', role: 'alert' }, 'Sign in with a staff account to continue.'),
        el('a', { href: '/login.html' }, 'Sign in'),
      );
    } else {
      app.replaceChildren(el('p', { className: 'notice', role: 'alert' }, 'Staff check-in could not be loaded.'));
    }
  } finally {
    app.setAttribute('aria-busy', 'false');
  }
}

window.addEventListener('pagehide', stopCamera, { once: true });
loadCheckinPage();

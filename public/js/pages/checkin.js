
import * as api from '../api.js';
import { getUser, clearSession } from '../session.js';
import { el } from '../ui.js';

const user = getUser();

const form = document.querySelector('#checkin-form');
const eventSelect = document.querySelector('#event');
const tokenInput = document.querySelector('#ticket-token');
const status = document.querySelector('#status');
const checkinButton = document.querySelector('#checkin-button');
const logoutButton = document.querySelector('#logout');

function logout() {
    clearSession();
    window.location.href = '/login.html';
}

logoutButton?.addEventListener('click', logout);

if (!user || user.role !== 'staff') {
    form.replaceWith(
        el('p', {
            class: 'error',
            role: 'alert',
            text: 'Staff access required. Please sign in with a staff account.',
        }),
    );
    status.textContent = '';
} else {
    await loadEvents();
}

async function loadEvents() {
    status.textContent = 'Loading events...';

    try {
        const { events } = await api.listEvents();

        eventSelect.replaceChildren(
            el('option', {
                value: '',
                text: 'Select an event',
            }),
        );

        if (events.length === 0) {
            status.textContent = 'No published events are available.';
            eventSelect.disabled = true;
            checkinButton.disabled = true;
            return;
        }

        for (const event of events) {
            eventSelect.append(
                el('option', {
                    value: event.id,
                    text: event.title,
                }),
            );
        }

        status.textContent = 'Ready for ticket check-in.';
    } catch (error) {
        status.textContent = `Could not load events: ${error.message}`;
    }
}

form.addEventListener('submit', async (event) => {
    event.preventDefault();

    const eventId = eventSelect.value;
    const token = tokenInput.value.trim();

    if (!eventId || !token) {
        status.textContent = 'Select an event and enter a ticket token.';
        return;
    }

    checkinButton.disabled = true;
    status.textContent = 'Verifying ticket...';

    try {
        const result = await api.checkInTicket({ eventId, token });

        status.textContent =
            `SUCCESS: Booking ${result.reference} checked in at ${result.checkedInAt}.`;

        tokenInput.value = '';
    } catch (error) {
        if (error.code === 'ALREADY_CHECKED_IN') {
            status.textContent = error.checkedInAt
                ? `ALREADY USED: First checked in at ${error.checkedInAt}.`
                : 'ALREADY USED: This ticket has already been checked in.';
        } else if (error.code === 'INVALID') {
            status.textContent = 'INVALID: This ticket cannot be used for this event.';
        } else if (error.code === 'FORBIDDEN') {
            status.textContent = 'ACCESS DENIED: Staff access is required.';
        } else {
            status.textContent = `Check-in failed: ${error.message}`;
        }
    } finally {
        checkinButton.disabled = false;
    }
});

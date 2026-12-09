import {
  addTier,
  createEvent,
  getCurrentUser,
  listOrganizerEvents,
  publishEvent,
} from '../api.js';
import { clearSession } from '../session.js';
import { el, formatPrice } from '../ui.js';

const app = document.querySelector('#app');
let draftEvent;

function errorPanel(message) {
  return el(
    'section',
    { className: 'event-detail' },
    el('p', { className: 'notice', role: 'alert' }, message),
    el('a', { href: '/login.html' }, 'Sign in'),
  );
}

function eventCard(event) {
  return el(
    'article',
    { className: 'event-card' },
    el('h3', {}, event.title),
    el('p', {}, `${event.city} · ${event.venue}`),
    el('p', {}, `Status: ${event.status}`),
    el('p', {}, `${event.tierCount} ticket tier${event.tierCount === 1 ? '' : 's'}`),
    el('p', {}, event.minPriceCents === null ? 'No ticket price' : `From ${formatPrice(event.minPriceCents)}`),
  );
}

function renderDashboard(user, events, message = '') {
  const createMessage = el('p', { className: 'form-message', role: 'status', 'aria-live': 'polite' }, message);
  const eventForm = el(
    'form',
    {
      className: 'stack-form',
      onSubmit: async (event) => {
        event.preventDefault();
        const formData = new FormData(eventForm);
        createMessage.textContent = 'Creating draft event...';
        for (const control of eventForm.querySelectorAll('input, button')) control.disabled = true;
        try {
          draftEvent = await createEvent({
            title: formData.get('title'),
            city: formData.get('city'),
            venue: formData.get('venue'),
            startsAt: new Date(formData.get('startsAt')).toISOString(),
          });
          createMessage.textContent = `Draft created: ${draftEvent.title}. Add its first tier below.`;
          tierEventLabel.textContent = draftEvent.title;
          tierSection.hidden = false;
        } catch (error) {
          createMessage.textContent = error.code === 'VALIDATION'
            ? 'Check the event title, city, and date.'
            : 'The event could not be created. Please try again.';
        } finally {
          for (const control of eventForm.querySelectorAll('input, button')) control.disabled = false;
        }
      },
    },
    el('div', { className: 'field' }, el('label', { htmlFor: 'event-title' }, 'Event title'),
      el('input', { id: 'event-title', name: 'title', required: true })),
    el('div', { className: 'field' }, el('label', { htmlFor: 'event-city' }, 'City'),
      el('input', { id: 'event-city', name: 'city', required: true })),
    el('div', { className: 'field' }, el('label', { htmlFor: 'event-venue' }, 'Venue'),
      el('input', { id: 'event-venue', name: 'venue' })),
    el('div', { className: 'field' }, el('label', { htmlFor: 'event-starts' }, 'Date and time'),
      el('input', { id: 'event-starts', name: 'startsAt', type: 'datetime-local', required: true })),
    el('button', { type: 'submit' }, 'Create draft event'),
    createMessage,
  );

  const tierMessage = el('p', { className: 'form-message', role: 'status', 'aria-live': 'polite' });
  const tierEventLabel = el('p', { className: 'muted' });
  const tierSection = el(
    'section',
    { className: 'event-detail', hidden: true },
    el('h2', {}, 'Add first ticket tier'),
    tierEventLabel,
    el(
      'form',
      {
        className: 'stack-form',
        onSubmit: async (event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const formData = new FormData(form);
          tierMessage.textContent = 'Saving ticket tier...';
          for (const control of form.querySelectorAll('input, button')) control.disabled = true;
          try {
            await addTier(draftEvent.id, {
              name: formData.get('name'),
              priceCents: Number(formData.get('priceCents')),
              capacity: Number(formData.get('capacity')),
            });
            tierMessage.textContent = 'Ticket tier saved. Publish the event when you are ready.';
            publishButton.disabled = false;
          } catch (error) {
            tierMessage.textContent = error.code === 'VALIDATION'
              ? 'Enter a tier name, whole-number price in cents, and capacity of at least 1.'
              : 'Ticket tier could not be saved. Please try again.';
          } finally {
            for (const control of form.querySelectorAll('input, button')) control.disabled = false;
          }
        },
      },
      el('div', { className: 'field' }, el('label', { htmlFor: 'tier-name' }, 'Tier name'),
        el('input', { id: 'tier-name', name: 'name', required: true })),
      el('div', { className: 'field' }, el('label', { htmlFor: 'tier-price' }, 'Price in cents / kobo'),
        el('input', { id: 'tier-price', name: 'priceCents', type: 'number', min: '0', step: '1', required: true })),
      el('div', { className: 'field' }, el('label', { htmlFor: 'tier-capacity' }, 'Capacity'),
        el('input', { id: 'tier-capacity', name: 'capacity', type: 'number', min: '1', step: '1', required: true })),
      el('button', { type: 'submit' }, 'Add ticket tier'),
      tierMessage,
    ),
  );
  const publishButton = el('button', {
    type: 'button',
    disabled: true,
    onClick: async () => {
      publishButton.disabled = true;
      tierMessage.textContent = 'Publishing event...';
      try {
        await publishEvent(draftEvent.id);
        tierMessage.textContent = 'Event published and available to attendees.';
        draftEvent = undefined;
        tierSection.hidden = true;
        await refreshEvents();
      } catch (error) {
        tierMessage.textContent = error.code === 'INVALID_STATE'
          ? 'Add at least one ticket tier before publishing.'
          : 'The event could not be published. Please try again.';
        publishButton.disabled = false;
      }
    },
  }, 'Publish event');
  tierSection.append(publishButton);

  app.replaceChildren(
    el('h1', { className: 'page-heading' }, 'Organizer dashboard'),
    el('p', { className: 'lead' }, `Signed in as ${user.email}`),
    el('section', { className: 'event-detail' }, el('h2', {}, 'Create an event'), eventForm),
    tierSection,
    el('section', {}, el('h2', {}, 'Your events'), el('section', {
      id: 'organizer-events',
      className: 'event-grid',
      'aria-label': 'Your events',
    }, ...events.map(eventCard))),
  );
  return tierMessage;
}

let activeUser;

async function refreshEvents() {
  const { events } = await listOrganizerEvents();
  const listing = app.querySelector('#organizer-events');
  if (listing) listing.replaceChildren(...events.map(eventCard));
}

async function loadDashboard() {
  app.setAttribute('aria-busy', 'true');
  try {
    activeUser = await getCurrentUser();
    if (activeUser.role !== 'organizer') {
      app.replaceChildren(errorPanel('This dashboard is only available to organizer accounts.'));
      return;
    }
    const { events } = await listOrganizerEvents();
    renderDashboard(activeUser, events);
  } catch (error) {
    if (error.code === 'UNAUTHENTICATED') {
      clearSession();
      app.replaceChildren(errorPanel('Sign in with an organizer account to continue.'));
    } else {
      app.replaceChildren(errorPanel('The organizer dashboard could not be loaded. Please try again.'));
    }
  } finally {
    app.setAttribute('aria-busy', 'false');
  }
}

loadDashboard();

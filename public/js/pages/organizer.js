import {
  createEvent,
  addTier,
  listOrganizerEvents,
  publishEvent,
  unpublishEvent,
} from '../api.js';

import { requireAuth, logout } from '../session.js';
import { el, formatPrice } from '../ui.js';

const form = document.querySelector('#event-form');
const message = document.querySelector('#organizer-message');
const eventsList = document.querySelector('#organizer-events');

const logoutButton = document.querySelector('#logout-button');

if (logoutButton) {
  logoutButton.addEventListener('click', logout);
}

if (requireAuth('organizer')) {
  loadEvents();
}

function showMessage(text) {
  message.textContent = text;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  showMessage('Creating event...');

  try {
    await createEvent({
      title: document.querySelector('#event-title').value.trim(),
      description: document.querySelector('#event-description').value.trim(),
      city: document.querySelector('#event-city').value.trim(),
      venue: document.querySelector('#event-venue').value.trim(),
      startsAt: new Date(
        document.querySelector('#event-date').value
      ).toISOString(),
    });

    form.reset();
    showMessage('Event created successfully. Add a ticket tier below.');
    await loadEvents();
  } catch (error) {
    showMessage(error.message);
  }
});

async function loadEvents() {
  try {
    const result = await listOrganizerEvents();
    const events = Array.isArray(result)
      ? result
      : result.events ?? [];

    eventsList.replaceChildren();

    if (events.length === 0) {
      eventsList.appendChild(
        el('p', { text: 'You have not created any events yet.' })
      );
      return;
    }

    for (const event of events) {
      const card = el('article', { className: 'event-card' }, [
        el('h3', { text: event.title }),
        el('p', { text: `${event.city} - ${event.venue}` }),
        el('p', { text: `Status: ${event.status}` }),
      ]);

      const tierHeading = el('h4', { text: 'Add ticket tier' });

      const tierForm = el('form', { className: 'tier-form' }, [
        tierHeading,

        el('label', { text: 'Tier name' }),
        el('input', {
          name: 'name',
          placeholder: 'Regular',
          required: true,
        }),

        el('label', { text: 'Price (NGN)' }),
        el('input', {
          name: 'price',
          type: 'number',
          min: '0',
          step: '1',
          placeholder: '5000',
          required: true,
        }),

        el('label', { text: 'Capacity' }),
        el('input', {
          name: 'capacity',
          type: 'number',
          min: '1',
          step: '1',
          placeholder: '100',
          required: true,
        }),

        el('button', {
          type: 'submit',
          text: 'Add ticket tier',
        }),
      ]);

      tierForm.addEventListener('submit', async (submitEvent) => {
        submitEvent.preventDefault();

        const data = new FormData(tierForm);

        try {
          await addTier(event.id, {
            name: data.get('name').trim(),
            priceCents: Math.round(Number(data.get('price')) * 100),
            capacity: Number(data.get('capacity')),
          });

          showMessage('Ticket tier added successfully.');
          await loadEvents();
        } catch (error) {
          showMessage(error.message);
        }
      });

      card.appendChild(tierForm);

      const tiersHeading = el('h4', { text: 'Available ticket tiers' });
      card.appendChild(tiersHeading);

      if (!event.tiers || event.tiers.length === 0) {
        card.appendChild(
          el('p', { text: 'No ticket tiers added yet.' })
        );
      } else {
        for (const tier of event.tiers) {
          card.appendChild(
            el('p', {
              text: `${tier.name}: ${formatPrice(tier.priceCents)} - ${tier.capacity} seats`,
            })
          );
        }
      }

      const actionButton = el('button', {
        type: 'button',
        text: event.status === 'published'
          ? 'Unpublish event'
          : 'Publish event',
      });

      actionButton.disabled = !event.tiers || event.tiers.length === 0;

      actionButton.addEventListener('click', async () => {
        try {
          if (event.status === 'published') {
            await unpublishEvent(event.id);
          } else {
            await publishEvent(event.id);
          }

          showMessage('Event status updated successfully.');
          await loadEvents();
        } catch (error) {
          showMessage(error.message);
        }
      });

      card.appendChild(actionButton);
      eventsList.appendChild(card);
    }
  } catch (error) {
    showMessage(error.message);
  }
}

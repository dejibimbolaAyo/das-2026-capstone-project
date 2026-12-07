import {
  listMyEvents,
  createEvent,
  addTicketTier,
  publishEvent,
  unpublishEvent,
} from '../api.js';

import { formatMoney, formatDate } from '../ui.js';

const eventForm = document.querySelector('#event-form');
const eventsList = document.querySelector('#events-list');
const formMessage = document.querySelector('#form-message');

async function loadEvents() {
  eventsList.textContent = 'Loading your events...';

  try {
    const result = await listMyEvents();
    eventsList.replaceChildren();

    if (!result.events || result.events.length === 0) {
      eventsList.textContent = 'You have not created any events yet.';
      return;
    }

    for (const event of result.events) {
      const card = document.createElement('article');
      card.className = 'card';

      const heading = document.createElement('h2');
      heading.textContent = event.title;

      const details = document.createElement('p');
      details.textContent =
        `${event.city} | ${event.venue} | ` +
        `${formatDate(event.startsAt)}`;

      const status = document.createElement('p');
      status.textContent = `Status: ${event.status}`;

      const tierHeading = document.createElement('h3');
      tierHeading.textContent = 'Ticket tiers';

      const tiers = document.createElement('div');

      for (const tier of event.tiers || []) {
        const item = document.createElement('p');
        item.textContent =
          `${tier.name}: ${formatMoney(tier.priceCents)}`;
        tiers.append(item);
      }

      const tierForm = document.createElement('form');
      tierForm.innerHTML = `
        <h3>Add a ticket tier</h3>
        <label>Tier name
          <input name="name" required>
        </label>
        <label>Price (in kobo)
          <input name="priceCents" type="number" min="0" required>
        </label>
        <label>Capacity
          <input name="capacity" type="number" min="1" required>
        </label>
        <button type="submit">Add Tier</button>
      `;

      tierForm.addEventListener('submit', async (e) => {
        e.preventDefault();

        const details = {
          name: tierForm.elements.name.value.trim(),
          priceCents: Number(tierForm.elements.priceCents.value),
          capacity: Number(tierForm.elements.capacity.value),
        };

        try {
          await addTicketTier(event.id, details);
          await loadEvents();
        } catch (error) {
          alert(error.message);
        }
      });

      const publishButton = document.createElement('button');

      if (event.status === 'published') {
        publishButton.textContent = 'Unpublish Event';
        publishButton.addEventListener('click', async () => {
          try {
            await unpublishEvent(event.id);
            await loadEvents();
          } catch (error) {
            alert(error.message);
          }
        });
      } else {
        publishButton.textContent = 'Publish Event';
        publishButton.addEventListener('click', async () => {
          try {
            await publishEvent(event.id);
            await loadEvents();
          } catch (error) {
            alert(error.message);
          }
        });
      }

      card.append(
        heading,
        details,
        status,
        tierHeading,
        tiers,
        tierForm,
        publishButton
      );

      eventsList.append(card);
    }
  } catch (error) {
    eventsList.textContent = error.message;
  }
}

eventForm.addEventListener('submit', async (e) => {
  e.preventDefault();

  formMessage.textContent = 'Creating event...';

  const details = {
    title: eventForm.elements.title.value.trim(),
    city: eventForm.elements.city.value.trim(),
    venue: eventForm.elements.venue.value.trim(),
    startsAt: new Date(
      eventForm.elements.startsAt.value
    ).toISOString(),
  };

  try {
    await createEvent(details);
    eventForm.reset();
    formMessage.textContent = 'Event created successfully!';
    await loadEvents();
  } catch (error) {
    formMessage.textContent = error.message;
  }
});

loadEvents();
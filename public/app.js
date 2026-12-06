const $ = (id) => document.getElementById(id);

function currentUser() {
  return $('userIdInput').value.trim() || 'ada';
}

function formatMoney(cents) {
  return `₦${(cents / 100).toLocaleString(undefined, { minimumFractionDigits: 2 })}`;
}

function showToast(message, isError = false) {
  const el = $('toast');
  el.textContent = message;
  el.className = `toast ${isError ? 'error' : ''}`;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add('hidden'), 4500);
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: {
      'content-type': 'application/json',
      'x-user-id': currentUser(),
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error?.message || data.message || `Request failed (${res.status})`);
  }
  return data;
}

// ---- Navigation Tabs ----
function switchTab(tabName) {
  document.querySelectorAll('.nav-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.classList.toggle('hidden', p.id !== `tab-${tabName}`);
  });
  if (tabName === 'browse') loadEvents($('cityFilter').value.trim());
}

document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

$('brandHome').addEventListener('click', (e) => {
  e.preventDefault();
  switchTab('browse');
});

// ---- Modal ----
function closeModal() {
  $('ticketModal').classList.add('hidden');
}
$('closeModalBtn').addEventListener('click', closeModal);
$('ticketModal').addEventListener('click', (e) => {
  if (e.target === $('ticketModal')) closeModal();
});

// ---- Tab 1: Browse & Book ----
async function loadEvents(city = '') {
  const qs = city ? `?city=${encodeURIComponent(city)}` : '';
  try {
    const { events } = await api(`/api/events${qs}`);
    $('eventCount').textContent = `${events.length} event${events.length === 1 ? '' : 's'}`;
    const list = $('eventsList');

    if (!events.length) {
      list.innerHTML = `<div class="surface-card"><p class="muted" style="margin:0">No published events found. Try clearing the search or create &amp; publish one in <strong>Create Event</strong>.</p></div>`;
      return;
    }

    list.innerHTML = events
      .map((ev) => {
        const d = new Date(ev.startsAt);
        const month = d.toLocaleString(undefined, { month: 'short' });
        const day = d.getDate();
        return `
          <article class="event-card">
            <div class="event-cover">
              <div class="date-chip">
                <span class="month">${month}</span>
                <span class="day">${day}</span>
              </div>
              <span class="badge">${ev.status}</span>
            </div>
            <div class="event-body">
              <h3>${ev.title}</h3>
              <p class="event-meta">
                ${ev.city} &bull; ${ev.venue || 'Venue TBA'}<br />
                ${d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
              </p>
              <button class="btn-primary" onclick="openEvent('${ev.id}')">Get Tickets</button>
            </div>
          </article>`;
      })
      .join('');
  } catch (err) {
    showToast(err.message, true);
  }
}

window.openEvent = async function openEvent(eventId) {
  try {
    const ev = await api(`/api/events/${eventId}`);
    const tiers = ev.tiers || [];
    $('eventDetail').innerHTML = `
      <h2 style="margin:0 0 0.25rem">${ev.title}</h2>
      <p class="muted" style="margin:0 0 1.25rem">
        ${ev.city} &bull; ${ev.venue} &bull; ${new Date(ev.startsAt).toLocaleString()}
      </p>
      <h3 style="margin:0 0 0.5rem;font-size:1rem">Select Tickets</h3>
      ${
        tiers.length
          ? tiers
              .map((t) => {
                const left = t.capacity - t.sold;
                return `
                  <div class="tier-row">
                    <div>
                      <strong>${t.name}</strong> &mdash; <span style="color:var(--primary);font-weight:700">${formatMoney(t.priceCents)}</span><br />
                      <span class="muted" style="font-size:0.84rem">${left} of ${t.capacity} seats available</span>
                    </div>
                    <div class="inline-form">
                      <input id="qty-${t.id}" type="number" min="1" max="${Math.min(10, Math.max(1, left))}" value="1" style="width:68px;padding:0.5rem;border:1px solid var(--border);border-radius:8px" />
                      <button class="btn-primary" ${left === 0 ? 'disabled' : ''} onclick="bookTier('${t.id}')">
                        ${left === 0 ? 'Sold Out' : 'Reserve'}
                      </button>
                    </div>
                  </div>`;
              })
              .join('')
          : '<p class="muted">No ticket tiers available for this event yet.</p>'
      }
    `;
    $('ticketModal').classList.remove('hidden');
  } catch (err) {
    showToast(err.message, true);
  }
};

window.bookTier = async function bookTier(tierId) {
  const quantity = Number($(`qty-${tierId}`).value);
  try {
    const booking = await api('/api/bookings', {
      method: 'POST',
      body: JSON.stringify({ tierId, quantity }),
    });
    closeModal();
    showToast(`Seats reserved! Reference: ${booking.reference}`);
    $('refInput').value = booking.reference;
    switchTab('booking');
    renderBooking(booking);
  } catch (err) {
    showToast(err.message, true);
  }
};

$('searchForm').addEventListener('submit', (e) => {
  e.preventDefault();
  loadEvents($('cityFilter').value.trim());
});

$('clearFilterBtn').addEventListener('click', () => {
  $('cityFilter').value = '';
  loadEvents();
});

// ---- Tab 2: Manage Booking ----
function renderBooking(b) {
  const box = $('bookingResult');
  box.classList.remove('hidden');
  box.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:1rem">
      <h2 style="margin:0">Booking ${b.reference}</h2>
      <span class="badge ${b.status}">${b.status}</span>
    </div>
    <p style="margin:0.75rem 0">
      Quantity: <strong>${b.quantity}</strong> &bull; Total: <strong style="color:var(--primary)">${formatMoney(b.amountCents)}</strong>
    </p>
    <p class="muted" style="font-size:0.88rem;margin:0">
      Attendee: ${b.userId} &bull; Created: ${new Date(b.createdAt).toLocaleString()}
    </p>
    ${
      b.status === 'pending'
        ? `
          <div class="inline-form" style="margin-top:1.25rem;padding-top:1rem;border-top:1px solid var(--border)">
            <select id="payToken">
              <option value="tok_ok">Test Card — Approved (tok_ok)</option>
              <option value="tok_decline">Test Card — Declined (tok_decline)</option>
            </select>
            <button class="btn-success" onclick="payBooking('${b.reference}')">Pay Now</button>
            <button class="btn-danger" onclick="cancelBooking('${b.reference}')">Cancel Booking</button>
          </div>`
        : ''
    }
  `;
}

$('lookupForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const booking = await api(`/api/bookings/${encodeURIComponent($('refInput').value.trim())}`);
    renderBooking(booking);
  } catch (err) {
    showToast(err.message, true);
  }
});

window.payBooking = async function payBooking(reference) {
  try {
    const updated = await api(`/api/bookings/${encodeURIComponent(reference)}/pay`, {
      method: 'POST',
      body: JSON.stringify({ paymentToken: $('payToken').value }),
    });
    showToast(`Payment confirmed for ${updated.reference}!`);
    renderBooking(updated);
  } catch (err) {
    showToast(err.message, true);
  }
};

window.cancelBooking = async function cancelBooking(reference) {
  try {
    const updated = await api(`/api/bookings/${encodeURIComponent(reference)}/cancel`, {
      method: 'POST',
    });
    showToast(`Booking ${updated.reference} cancelled. Seats released.`);
    renderBooking(updated);
  } catch (err) {
    showToast(err.message, true);
  }
};

// ---- Tab 3: Organizer Studio ----
$('createEventForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    const ev = await api('/api/events', {
      method: 'POST',
      body: JSON.stringify({
        title: fd.get('title'),
        city: fd.get('city'),
        venue: fd.get('venue'),
        startsAt: fd.get('startsAt'),
      }),
    });
    $('orgEventId').value = ev.id;
    showToast(`Draft event created! ID: ${ev.id}`);
    $('orgOutput').classList.remove('hidden');
    $('orgOutput').innerHTML = `<p style="margin:0">Created draft <strong>${ev.title}</strong> (ID: <code>${ev.id}</code>). Add a ticket tier in Step 2, then click <strong>Publish Live</strong>.</p>`;
  } catch (err) {
    showToast(err.message, true);
  }
});

$('addTierForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const eventId = fd.get('eventId').trim();
  try {
    const tier = await api(`/api/events/${encodeURIComponent(eventId)}/tiers`, {
      method: 'POST',
      body: JSON.stringify({
        name: fd.get('name'),
        priceCents: Number(fd.get('priceCents')),
        capacity: Number(fd.get('capacity')),
      }),
    });
    showToast(`Added "${tier.name}" tier (${tier.capacity} seats).`);
  } catch (err) {
    showToast(err.message, true);
  }
});

$('publishEventBtn').addEventListener('click', async () => {
  const eventId = $('orgEventId').value.trim();
  if (!eventId) return showToast('Enter an Event ID first.', true);
  try {
    const ev = await api(`/api/events/${encodeURIComponent(eventId)}/publish`, { method: 'POST' });
    showToast(`"${ev.title}" is now live!`);
  } catch (err) {
    showToast(err.message, true);
  }
});

// Initial load
loadEvents();
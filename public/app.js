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
  showToast._t = setTimeout(() => el.classList.add('hidden'), 5000);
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

// ---- Tabs ----
document.querySelectorAll('.tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.panel').forEach((p) => p.classList.add('hidden'));
    btn.classList.add('active');
    $(`tab-${btn.dataset.tab}`).classList.remove('hidden');
    if (btn.dataset.tab === 'browse') loadEvents();
  });
});

// ---- Tab 1: Browse & Book ----
async function loadEvents(city = '') {
  const qs = city ? `?city=${encodeURIComponent(city)}` : '';
  try {
    const { events } = await api(`/api/events${qs}`);
    const list = $('eventsList');
    if (!events.length) {
      list.innerHTML = `<p class="hint">No published events found. Seed the DB or create &amp; publish one in Organizer Studio.</p>`;
      return;
    }
    list.innerHTML = events
      .map(
        (ev) => `
        <div class="card">
          <span class="badge ${ev.status}">${ev.status}</span>
          <h3>${ev.title}</h3>
          <p class="hint">${ev.city} • ${ev.venue || 'TBA'}<br>${new Date(ev.startsAt).toLocaleString()}</p>
          <button onclick="openEvent('${ev.id}')">View Tickets</button>
        </div>`,
      )
      .join('');
  } catch (err) {
    showToast(err.message, true);
  }
}

window.openEvent = async function openEvent(eventId) {
  try {
    const ev = await api(`/api/events/${eventId}`);
    const tiers = ev.tiers || [];
    const detail = $('eventDetail');
    detail.classList.remove('hidden');
    detail.innerHTML = `
      <h2>${ev.title}</h2>
      <p class="hint">${ev.city} • ${ev.venue} • ${new Date(ev.startsAt).toLocaleString()}</p>
      <h3>Ticket Tiers</h3>
      ${
        tiers.length
          ? tiers
              .map((t) => {
                const left = t.capacity - t.sold;
                return `
                  <div class="tier-row">
                    <div>
                      <strong>${t.name}</strong> — ${formatMoney(t.priceCents)}<br>
                      <span class="hint">${left} of ${t.capacity} seats left</span>
                    </div>
                    <div class="inline-form">
                      <input id="qty-${t.id}" type="number" min="1" max="${Math.min(10, Math.max(1, left))}" value="1" style="width:70px" />
                      <button ${left === 0 ? 'disabled' : ''} onclick="bookTier('${t.id}')">
                        ${left === 0 ? 'Sold Out' : 'Book'}
                      </button>
                    </div>
                  </div>`;
              })
              .join('')
          : '<p class="hint">No ticket tiers added yet.</p>'
      }
    `;
    detail.scrollIntoView({ behavior: 'smooth' });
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
    showToast(`Booked! Reference: ${booking.reference}`);
    $('refInput').value = booking.reference;
    document.querySelector('[data-tab="booking"]').click();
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
    <div style="display:flex;justify-content:space-between;align-items:center">
      <h2>Booking ${b.reference}</h2>
      <span class="badge ${b.status}">${b.status}</span>
    </div>
    <p>Quantity: <strong>${b.quantity}</strong> • Total: <strong>${formatMoney(b.amountCents)}</strong></p>
    <p class="hint">User: ${b.userId} • Created: ${new Date(b.createdAt).toLocaleString()}</p>
    ${
      b.status === 'pending'
        ? `
          <div class="inline-form" style="margin-top:1rem">
            <select id="payToken">
              <option value="tok_ok">Test Card (Approved: tok_ok)</option>
              <option value="tok_decline">Test Card (Declined: tok_decline)</option>
            </select>
            <button class="success" onclick="payBooking('${b.reference}')">Pay Now</button>
            <button class="danger" onclick="cancelBooking('${b.reference}')">Cancel</button>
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
    $('orgOutput').innerHTML = `<p>Created draft event <strong>${ev.title}</strong> (ID: <code>${ev.id}</code>). Now add a tier and click Publish.</p>`;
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
    showToast(`Tier "${tier.name}" added (${tier.capacity} seats).`);
  } catch (err) {
    showToast(err.message, true);
  }
});

$('publishEventBtn').addEventListener('click', async () => {
  const eventId = $('orgEventId').value.trim();
  if (!eventId) return showToast('Enter an Event ID first.', true);
  try {
    const ev = await api(`/api/events/${encodeURIComponent(eventId)}/publish`, { method: 'POST' });
    showToast(`Published "${ev.title}"! It is now live under Browse Events.`);
  } catch (err) {
    showToast(err.message, true);
  }
});

// Initial load
loadEvents();
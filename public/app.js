const $ = (id) => document.getElementById(id);

let authToken = localStorage.getItem('eb_token') || '';
let currentUser = JSON.parse(localStorage.getItem('eb_user') || 'null');

function saveAuth(token, user) {
  authToken = token;
  currentUser = user;
  if (token && user) {
    localStorage.setItem('eb_token', token);
    localStorage.setItem('eb_user', JSON.stringify(user));
  } else {
    localStorage.removeItem('eb_token');
    localStorage.removeItem('eb_user');
  }
  renderAuthArea();
}

function renderAuthArea() {
  const area = $('authArea');
  if (currentUser) {
    area.innerHTML = `
      <div class="user-pill">
        <span class="user-dot"></span>
        <span>${currentUser.name} (${currentUser.role})</span>
      </div>
      <button class="btn-ghost" id="logoutBtn" style="padding:0.4rem 0.8rem">Log out</button>
    `;
    $('logoutBtn').addEventListener('click', () => {
      saveAuth('', null);
      showToast('Logged out.');
      $('myBookingsList').innerHTML = '';
      $('bookingResult').classList.add('hidden');
    });
  } else {
    area.innerHTML = `<button class="btn-primary" id="openAuthBtn" style="padding:0.45rem 1rem">Sign In / Sign Up</button>`;
    $('openAuthBtn').addEventListener('click', () => openAuthModal('login'));
  }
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
  const headers = {
    'content-type': 'application/json',
    ...(options.headers || {}),
  };
  if (authToken) {
    headers.authorization = `Bearer ${authToken}`;
  }
  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error?.message || data.message || `Request failed (${res.status})`);
  }
  return data;
}

// ---- Auth Modal ----
function openAuthModal(mode = 'login') {
  $('authModal').classList.remove('hidden');
  const isLogin = mode === 'login';
  $('loginForm').classList.toggle('hidden', !isLogin);
  $('signupForm').classList.toggle('hidden', isLogin);
  $('showLoginTab').className = isLogin ? 'btn-primary' : 'btn-secondary';
  $('showSignupTab').className = isLogin ? 'btn-secondary' : 'btn-primary';
}

function closeAuthModal() {
  $('authModal').classList.add('hidden');
}

$('closeAuthModalBtn').addEventListener('click', closeAuthModal);
$('authModal').addEventListener('click', (e) => {
  if (e.target === $('authModal')) closeAuthModal();
});
$('showLoginTab').addEventListener('click', () => openAuthModal('login'));
$('showSignupTab').addEventListener('click', () => openAuthModal('signup'));

$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    const res = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: fd.get('email'), password: fd.get('password') }),
    });
    saveAuth(res.token, res.user);
    closeAuthModal();
    e.target.reset();
    showToast(`Welcome back, ${res.user.name}!`);
  } catch (err) {
    showToast(err.message, true);
  }
});

$('signupForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    const res = await api('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        name: fd.get('name'),
        email: fd.get('email'),
        password: fd.get('password'),
        role: fd.get('role'),
      }),
    });
    saveAuth(res.token, res.user);
    closeAuthModal();
    e.target.reset();
    showToast(`Account created as ${res.user.role}!`);
  } catch (err) {
    showToast(err.message, true);
  }
});

// ---- Navigation Tabs ----
function switchTab(tabName) {
  document.querySelectorAll('.nav-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.classList.toggle('hidden', p.id !== `tab-${tabName}`);
  });
  if (tabName === 'browse') loadEvents($('cityFilter').value.trim());
  if (tabName === 'booking') loadMyBookings();
}

document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

$('brandHome').addEventListener('click', (e) => {
  e.preventDefault();
  switchTab('browse');
});

// ---- Ticket Modal ----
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
      list.innerHTML = `<div class="surface-card"><p class="muted" style="margin:0">No published events found. Sign up as an Organizer to publish one.</p></div>`;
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
  if (!authToken) {
    closeModal();
    showToast('Please sign in or create an account to book tickets.', true);
    return openAuthModal('signup');
  }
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

// ---- Tab 2: My Tickets & Booking Lookup ----
async function loadMyBookings() {
  const list = $('myBookingsList');
  if (!authToken) {
    list.innerHTML = `<div class="surface-card"><p class="muted" style="margin:0">Sign in to view all your tickets here.</p></div>`;
    return;
  }
  try {
    const { bookings } = await api('/api/bookings');
    if (!bookings.length) {
      list.innerHTML = `<div class="surface-card"><p class="muted" style="margin:0">You have no bookings yet. Browse events to reserve a seat!</p></div>`;
      return;
    }
    list.innerHTML = bookings
      .map(
        (b) => `
        <div class="surface-card" style="margin-bottom:0.85rem;display:flex;justify-content:space-between;align-items:center;gap:1rem">
          <div>
            <strong>${b.reference}</strong> &bull; ${b.quantity} seat(s) &bull; ${formatMoney(b.amountCents)}<br>
            <span class="muted" style="font-size:0.82rem">${new Date(b.createdAt).toLocaleString()}</span>
          </div>
          <div class="inline-form">
            <span class="badge ${b.status}">${b.status}</span>
            <button class="btn-secondary" onclick="viewBookingRef('${b.reference}')">Manage</button>
          </div>
        </div>`,
      )
      .join('');
  } catch (err) {
    showToast(err.message, true);
  }
}

window.viewBookingRef = async function viewBookingRef(ref) {
  $('refInput').value = ref;
  try {
    const booking = await api(`/api/bookings/${encodeURIComponent(ref)}`);
    renderBooking(booking);
  } catch (err) {
    showToast(err.message, true);
  }
};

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
      Created: ${new Date(b.createdAt).toLocaleString()}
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
  window.viewBookingRef($('refInput').value.trim());
});

window.payBooking = async function payBooking(reference) {
  try {
    const updated = await api(`/api/bookings/${encodeURIComponent(reference)}/pay`, {
      method: 'POST',
      body: JSON.stringify({ paymentToken: $('payToken').value }),
    });
    showToast(`Payment confirmed for ${updated.reference}!`);
    renderBooking(updated);
    loadMyBookings();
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
    loadMyBookings();
  } catch (err) {
    showToast(err.message, true);
  }
};

// ---- Tab 3: Organizer Studio ----
$('createEventForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!authToken) return openAuthModal('signup');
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
  if (!authToken) return openAuthModal('signup');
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
  if (!authToken) return openAuthModal('signup');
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
renderAuthArea();
loadEvents();
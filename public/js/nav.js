// The header, and the guard every protected page starts with.
// The server enforces roles on every request; this only decides what to show.

import { setSessionExpiredHandler } from './api.js';
import { clearSession, loadSession } from './session.js';
import { el, clear } from './ui.js';

export function renderNav() {
  const nav = document.querySelector('#nav');
  clear(nav);
  const session = loadSession();
  const role = session?.user?.role;

  const links = [['/', 'Events']];
  if (role === 'attendee') links.push(['/tickets', 'My tickets']);
  if (role === 'organizer') links.push(['/organizer', 'My events']);
  if (role === 'staff') links.push(['/checkin', 'Check-in']);
  links.push(['/docs', 'API docs']);
  nav.append(...links.map(([href, text]) => el('a', { href, text })));

  if (session) {
    nav.append(
      el('span', { class: 'who', text: `${session.user.name} (${role})` }),
      el('button', {
        type: 'button',
        class: 'link',
        text: 'Log out',
        onclick: () => {
          clearSession();
          location.href = '/';
        },
      }),
    );
  } else {
    nav.append(el('a', { href: '/login', text: 'Log in' }));
  }
}

function loginUrl() {
  return `/login?next=${encodeURIComponent(location.pathname + location.search)}`;
}

// A token the server stopped accepting: go to the login page and come back after.
setSessionExpiredHandler(() => {
  location.href = loginUrl();
});

// Call first on a page for certain roles. Returns the user, or null after it has
// shown why the page is not available (and where to log in).
export function requireRole(...roles) {
  renderNav();
  const session = loadSession();
  const main = document.querySelector('main');
  if (!session) {
    location.replace(loginUrl());
    return null;
  }
  if (!roles.includes(session.user.role)) {
    clear(main);
    main.append(
      el('h1', { text: 'Not for this account' }),
      el('p', { role: 'alert', class: 'error', text: `This page is for ${roles.join(' or ')} accounts. You are logged in as ${session.user.role}.` }),
      el('p', {}, [el('a', { href: '/', text: 'Back to all events' })]),
    );
    return null;
  }
  return session.user;
}

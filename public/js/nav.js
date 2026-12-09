// The header, and the guard every protected page starts with.
// The server enforces roles on every request; this only decides what to show.

import { setSessionExpiredHandler } from './api.js';
import { clearSession, loadSession } from './session.js';
import { el, clear } from './ui.js';

const NS = 'http://www.w3.org/2000/svg';

// The ticket mark from the design, built with the DOM so the page needs no inline markup.
function logoMark() {
  const svg = document.createElementNS(NS, 'svg');
  for (const [name, value] of Object.entries({
    width: '26', height: '26', viewBox: '0 0 24 24', fill: 'none', stroke: '#2F3FE0',
    'stroke-width': '2', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
  })) svg.setAttribute(name, value);
  const outline = document.createElementNS(NS, 'path');
  outline.setAttribute('d', 'M3 9V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a3 3 0 0 0 0 6v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a3 3 0 0 0 0-6z');
  const perforation = document.createElementNS(NS, 'path');
  perforation.setAttribute('d', 'M14 5v14');
  perforation.setAttribute('stroke-dasharray', '2 2.5');
  svg.append(outline, perforation);
  return svg;
}

function initials(name) {
  return String(name ?? '?').trim().split(/\s+/).slice(0, 2).map((word) => word[0]?.toUpperCase() ?? '').join('') || '?';
}

export function renderNav() {
  const header = document.querySelector('.site-header');
  clear(header);
  const session = loadSession();
  const role = session?.user?.role;
  const path = location.pathname.replace(/\/$/, '') || '/';

  const links = [['/', 'Events']];
  if (role === 'attendee') links.push(['/tickets', 'My tickets']);
  if (role === 'organizer') links.push(['/organizer', 'My events']);
  if (role === 'staff') links.push(['/checkin', 'Check-in']);
  links.push(['/docs', 'API docs']);
  const isCurrent = (href) => path === href || (href === '/' && path === '/event');

  const nav = el('nav', { id: 'nav', 'aria-label': 'Main' }, links.map(([href, text]) => el('a', { href, text, 'aria-current': isCurrent(href) ? 'page' : false })));
  nav.append(el('span', { class: 'nav-spacer' }));
  if (session) {
    nav.append(
      el('span', { class: 'user-chip' }, [
        el('span', { class: 'avatar', 'aria-hidden': 'true', text: initials(session.user.name) }),
        el('span', {}, [`${session.user.name} `, el('span', { class: 'role-tag', text: `(${role})` })]),
      ]),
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
    nav.append(el('a', { href: '/login', text: 'Log in', 'aria-current': path === '/login' ? 'page' : false }));
  }

  const brand = el('a', { class: 'brand', href: '/' }, [logoMark(), el('span', { text: 'Gatepass' })]);
  // On narrow screens the links fold into a menu opened by this button (CSS decides when it shows).
  const toggle = el('button', {
    type: 'button',
    class: 'nav-toggle',
    'aria-controls': 'nav',
    'aria-expanded': 'false',
    'aria-label': 'Menu',
  }, [el('span', { class: 'bar' }), el('span', { class: 'bar' }), el('span', { class: 'bar' })]);
  const setOpen = (open) => {
    header.classList.toggle('nav-open', open);
    toggle.setAttribute('aria-expanded', String(open));
  };
  toggle.addEventListener('click', () => setOpen(toggle.getAttribute('aria-expanded') !== 'true'));
  header.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
      setOpen(false);
      toggle.focus();
    }
  });
  header.append(el('div', { class: 'header-inner' }, [brand, toggle, nav]));

  if (!document.querySelector('.site-footer')) {
    document.body.append(
      el('footer', { class: 'site-footer' }, [
        el('div', { class: 'footer-inner' }, [
          el('span', { text: 'Gatepass · Payments are simulated. No real money moves.' }),
          el('span', { text: 'Every seat sold once. Every ticket checked at the door.' }),
        ]),
      ]),
    );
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

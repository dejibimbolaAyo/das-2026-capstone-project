import { el } from './ui.js';
import { getSessionUser } from './session.js';
import { logout } from './api.js';

export function renderNavigation() {
  const header = document.querySelector('.site-header');
  if (!header) return;

  const brand = header.querySelector('.brand');
  if (!brand) return;

  const existingLinks = [...header.querySelectorAll(':scope > a:not(.brand)')];
  const user = getSessionUser();

  const navigation = el('nav', {
    class: 'site-nav',
    'aria-label': 'Main navigation',
  });

  for (const link of existingLinks) {
    navigation.append(link);
  }

  if (!user) {
    navigation.append(
      el('a', { href: '/login', text: 'Login' }),
      el('a', { href: '/signup', text: 'Sign up' }),
    );
  } else {
    if (user.role === 'attendee') {
      navigation.append(
        el('a', { href: '/my-tickets', text: 'My Tickets' }),
      );
    }

      if (user.role === 'organizer') {
      navigation.append(
        el('a', { href: '/organizer', text: 'Organizer Dashboard' }),
        el('a', { href: '/checkin', text: 'Check-in' }),
      );
    }

    navigation.append(
      el('button', {
        type: 'button',
        class: 'nav-logout',
        text: 'Logout',
        onclick: () => {
          logout();
          window.location.assign('/');
        },
      }),
    );
  }

  const previousNavigation = header.querySelector('.site-nav');
  if (previousNavigation) {
    previousNavigation.replaceWith(navigation);
  } else {
    header.append(navigation);
  }
}

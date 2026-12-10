import * as api from '../api.js';
import { renderNav } from '../nav.js';
import { field, el, message } from '../ui.js';
import { homeFor, loadSession, safeNext, saveSession } from '../session.js';

renderNav();

const next = safeNext(new URLSearchParams(location.search).get('next'));

function finish(session) {
  saveSession(session);
  location.href = next ?? homeFor(session.user.role);
}

function build(form, { title, titleId, submitText, fields, run }) {
  const error = message('error');
  const button = el('button', { type: 'submit', class: 'primary', text: submitText });
  form.append(el('h2', { id: titleId, text: title }), ...fields, button, error);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.textContent = '';
    button.disabled = true;
    try {
      finish(await run(new FormData(form)));
    } catch (failure) {
      error.textContent = failure.message;
      button.disabled = false;
    }
  });
}

build(document.querySelector('#login-form'), {
  title: 'Welcome back',
  titleId: 'login-title',
  submitText: 'Log in',
  fields: [
    field('login-email', 'Email', { type: 'email', required: true, autocomplete: 'username' }),
    field('login-password', 'Password', { type: 'password', required: true, autocomplete: 'current-password' }),
  ],
  run: (data) => api.login({ email: data.get('login-email'), password: data.get('login-password') }),
});

build(document.querySelector('#signup-form'), {
  title: 'Create an account',
  titleId: 'signup-title',
  submitText: 'Sign up',
  fields: [
    field('signup-name', 'Name', { type: 'text', required: true, autocomplete: 'name' }),
    field('signup-email', 'Email', { type: 'email', required: true, autocomplete: 'email' }),
    field('signup-password', 'Password (at least 8 characters)', { type: 'password', required: true, minlength: 8, autocomplete: 'new-password' }),
    el('fieldset', { class: 'roles' }, [
      el('legend', { text: 'How will you use Gatepass?' }),
      ...[
        ['attendee', 'Attendee', 'Browse events, book tickets, join waitlists.'],
        ['organizer', 'Organizer', 'Publish events and manage ticket tiers.'],
        ['staff', 'Staff', 'Scan tickets at the gate for events you are assigned to.'],
      ].map(([value, title, detail]) =>
        el('label', { class: 'role-option' }, [
          el('input', { type: 'radio', name: 'signup-role', value, checked: value === 'attendee' }),
          el('span', {}, [el('strong', { text: title }), detail]),
        ]),
      ),
    ]),
  ],
  run: (data) =>
    api.signup({
      name: data.get('signup-name'),
      email: data.get('signup-email'),
      password: data.get('signup-password'),
      role: data.get('signup-role'),
    }),
});

// Tabs: Log in / Create account. Arrow keys move between them.
const tabs = [document.querySelector('#tab-login'), document.querySelector('#tab-signup')];
function selectTab(tab) {
  for (const other of tabs) {
    const selected = other === tab;
    other.setAttribute('aria-selected', String(selected));
    other.tabIndex = selected ? 0 : -1;
    document.getElementById(other.getAttribute('aria-controls')).hidden = !selected;
  }
}
tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => selectTab(tab));
  tab.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    const target = tabs[(index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    selectTab(target);
    target.focus();
  });
});
if (new URLSearchParams(location.search).get('tab') === 'signup') selectTab(tabs[1]);

if (loadSession()) {
  document.querySelector('.auth-card').prepend(el('p', { class: 'status', role: 'status', text: 'You are already logged in. Logging in again replaces that session.' }));
}

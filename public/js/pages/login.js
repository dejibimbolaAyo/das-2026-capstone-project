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
  title: 'Log in',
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
    el('div', { class: 'field' }, [
      el('label', { for: 'signup-role', text: 'I am an' }),
      el('select', { id: 'signup-role', name: 'signup-role' }, [
        el('option', { value: 'attendee', text: 'attendee (I buy tickets)' }),
        el('option', { value: 'organizer', text: 'organizer (I run events)' }),
        el('option', { value: 'staff', text: 'staff member (I scan tickets)' }),
      ]),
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

if (loadSession()) {
  document.querySelector('main').prepend(el('p', { class: 'status', role: 'status', text: 'You are already logged in. Logging in again replaces that session.' }));
}

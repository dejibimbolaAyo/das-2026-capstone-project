const form = document.querySelector('#checkin-form');
const result = document.querySelector('#result');

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  result.textContent = 'Checking…';
  const body = {
    eventId: document.querySelector('#event-id').value.trim(),
    code: document.querySelector('#ticket-code').value.trim(),
  };
  try {
    const response = await fetch('/api/checkin', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${document.querySelector('#staff-token').value.trim()}`,
      },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) {
      const details = data.error.details?.checkedInAt;
      result.textContent = details ? `${data.error.message} First used: ${details}` : data.error.message;
      return;
    }
    result.textContent = `Admitted ${data.quantity} ticket(s) at ${data.checkedInAt}`;
  } catch (error) {
    result.textContent = 'Could not reach the server.';
  }
});

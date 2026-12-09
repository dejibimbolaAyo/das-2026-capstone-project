import { useEffect, useState } from 'react';
import { Alert, Button, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import { checkin, listStaffEvents } from '../api/api.js';
import { formatDate } from '../lib/format.js';

// What the door staff sees for each reason a scan can fail. The server decides;
// this only words it.
const REJECTIONS = {
  INVALID_TICKET: 'Not a valid ticket. The code was edited or made up. Do not admit.',
  WRONG_EVENT: 'This ticket is for a different event. Do not admit.',
  ALREADY_USED: null, // the server message says when it was first scanned
  TICKET_VOID: null, // the server message says the booking was cancelled or refunded
};

export default function Staff() {
  const [events, setEvents] = useState([]);
  const [status, setStatus] = useState('loading');
  const [loadError, setLoadError] = useState('');
  const [eventId, setEventId] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null); // { ok, message }

  useEffect(() => {
    listStaffEvents()
      .then(({ events: assigned }) => {
        setEvents(assigned);
        setEventId(assigned[0]?.id ?? '');
        setStatus('ready');
      })
      .catch((error) => {
        setLoadError(error.message);
        setStatus('error');
      });
  }, []);

  async function handleScan(e) {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    try {
      const admitted = await checkin(eventId, code.trim());
      setResult({
        ok: true,
        message: `Admitted: booking ${admitted.reference}, ${admitted.quantity} × ${admitted.tierName}.`,
      });
      setCode('');
    } catch (error) {
      setResult({ ok: false, message: REJECTIONS[error.code] ?? error.message });
    }
    setBusy(false);
  }

  return (
    <Stack spacing={3}>
      <Typography variant="h4" component="h1">
        Check-in
      </Typography>

      {status === 'loading' && <Typography role="status">Loading your events…</Typography>}
      {status === 'error' && <Alert severity="error">Could not load your events. {loadError}</Alert>}
      {status === 'ready' && events.length === 0 && (
        <Alert severity="info">
          You are not assigned to any event yet. An organizer can assign you from their events page, using your email.
        </Alert>
      )}

      {status === 'ready' && events.length > 0 && (
        <Paper variant="outlined" component="form" onSubmit={handleScan} sx={{ p: 3, maxWidth: 560 }}>
          <Stack spacing={2}>
            <TextField select label="Event" value={eventId} onChange={(e) => setEventId(e.target.value)} required>
              {events.map((event) => (
                <MenuItem key={event.id} value={event.id}>
                  {event.title} · {formatDate(event.startsAt)}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="Ticket code"
              helperText="Paste the text read from the QR code."
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
              multiline
              minRows={2}
              slotProps={{ htmlInput: { autoCapitalize: 'off', autoCorrect: 'off', spellCheck: false } }}
            />
            <Button type="submit" variant="contained" disabled={busy || !code.trim()} sx={{ alignSelf: 'flex-start' }}>
              {busy ? 'Checking…' : 'Check in'}
            </Button>
            {result && (
              <Alert severity={result.ok ? 'success' : 'error'} role="status">
                {result.message}
              </Alert>
            )}
          </Stack>
        </Paper>
      )}
    </Stack>
  );
}

import { useState } from 'react';
import { Alert, Button, Stack, TextField, Typography } from '@mui/material';
import { checkInTicket } from '../api/api.js';

export default function Staff() {
  const [eventId, setEventId] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setResult(null);
    try {
      const checkedIn = await checkInTicket({ code, eventId });
      setResult({ severity: 'success', message: `Ticket ${checkedIn.reference} checked in at ${checkedIn.checkedInAt}.` });
      setCode('');
    } catch (error) {
      const checkedInAt = error.details?.checkedInAt;
      setResult({
        severity: 'error',
        message: checkedInAt ? `${error.message} First checked in at ${checkedInAt}.` : error.message,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stack spacing={2}>
      <Typography variant="h4" component="h1">
        Check-in
      </Typography>
      <Typography>Enter the event ID, then paste or scan a ticket QR code into the ticket code field.</Typography>
      <Stack component="form" spacing={2} onSubmit={submit} sx={{ maxWidth: 560 }}>
        <TextField
          label="Event ID"
          value={eventId}
          onChange={(event) => setEventId(event.target.value)}
          required
        />
        <TextField
          label="Ticket code"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          multiline
          minRows={2}
          required
        />
        <Button type="submit" variant="contained" disabled={busy}>
          {busy ? 'Checking ticket…' : 'Check in'}
        </Button>
      </Stack>
      {result && <Alert severity={result.severity}>{result.message}</Alert>}
    </Stack>
  );
}

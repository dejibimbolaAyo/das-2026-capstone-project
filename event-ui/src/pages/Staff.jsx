import { useState } from 'react';
import { Alert, Button, Stack, TextField, Typography } from '@mui/material';
import { checkin } from '../api/api.js';

export default function Staff() {
  const [eventId, setEventId] = useState('');
  const [code, setCode] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  async function handleSubmit(event) {
    event.preventEvent?.();
    event.preventDefault?.();
    setError('');
    setResult(null);
    try {
      setResult(await checkin(eventId.trim(), code.trim()));
    } catch (err) {
      setError(err.details?.checkedInAt ? `${err.message} First used: ${err.details.checkedInAt}` : err.message);
    }
  }

  return (
    <Stack component="form" onSubmit={handleSubmit} spacing={2} sx={{ maxWidth: 700 }}>
      <Typography variant="h4" component="h1">Check-in</Typography>
      <TextField label="Event ID" value={eventId} onChange={(e) => setEventId(e.target.value)} required />
      <TextField label="Ticket QR code or paste token" value={code} onChange={(e) => setCode(e.target.value)} required multiline minRows={3} />
      <Button type="submit" variant="contained">Check in ticket</Button>
      {result && <Alert severity="success">Admitted {result.quantity} ticket(s). Checked in at {result.checkedInAt}</Alert>}
      {error && <Alert severity="error">{error}</Alert>}
    </Stack>
  );
}

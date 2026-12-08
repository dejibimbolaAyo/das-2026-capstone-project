import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Chip, Paper, Stack, Typography } from '@mui/material';
import { acceptOffer } from '../api/api.js';
import { useCountdown } from '../hooks/useCountdown.js';
import { formatCountdown } from '../lib/format.js';

function Entry({ entry, onChanged }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Counting to a fixed deadline, the same hook the checkout uses.
  const seconds = useCountdown(entry.offerExpiresAt ?? new Date(0).toISOString());
  const offered = entry.status === 'offered';
  const late = offered && seconds === 0;

  async function accept() {
    setBusy(true);
    setError('');
    try {
      const booking = await acceptOffer(entry.id);
      // The seats are held. Go straight to paying for them.
      navigate(`/events/${entry.event.id}`, { state: { booking } });
    } catch (err) {
      setError(err.code === 'OFFER_EXPIRED' ? 'Too late: this offer has expired and passed to the next person.' : err.message);
      setBusy(false);
      onChanged();
    }
  }

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack direction="row" spacing={2} sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <Typography variant="h6" component="h3">
            {entry.event.title}
          </Typography>
          <Typography color="text.secondary">
            {entry.quantity} × {entry.tierName}
          </Typography>
          {!offered && <Typography role="status">You are number {entry.position} in line.</Typography>}
          {offered && !late && (
            <Typography role="timer">A seat is held for you for {formatCountdown(seconds)}.</Typography>
          )}
          {late && <Typography role="status">This offer has run out.</Typography>}
        </div>
        {offered ? (
          <Button variant="contained" onClick={accept} disabled={busy || late}>
            {busy ? 'Accepting…' : 'Accept the seat'}
          </Button>
        ) : (
          <Chip label="waiting" size="small" />
        )}
      </Stack>
      {error && <Alert severity="warning" sx={{ mt: 2 }}>{error}</Alert>}
    </Paper>
  );
}

export default function WaitlistOffers({ entries, onChanged }) {
  if (entries.length === 0) return null;
  return (
    <Stack spacing={2}>
      <Typography variant="h5" component="h2">
        Waitlist
      </Typography>
      {entries.map((entry) => (
        <Entry key={entry.id} entry={entry} onChanged={onChanged} />
      ))}
    </Stack>
  );
}

import { useState } from 'react';
import {
  Alert,
  Button,
  FormControl,
  FormControlLabel,
  FormLabel,
  Paper,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { createBooking, joinWaitlist } from '../api/api.js';
import { formatMoney } from '../lib/format.js';

export default function TicketForm({ event, onBooked }) {
  const firstAvailable = event.tiers.find((t) => t.seatsLeft > 0);
  const [tierId, setTierId] = useState(firstAvailable?.id ?? event.tiers[0]?.id ?? '');
  const [quantity, setQuantity] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [waitlistMessages, setWaitlistMessages] = useState({});

  const tier = event.tiers.find((t) => t.id === tierId);
  const max = tier?.seatsLeft > 0 ? Math.min(10, tier.seatsLeft) : 10;
  const invalid = !Number.isInteger(quantity) || quantity < 1 || quantity > max;
  const totalCents = invalid || !tier || tier.seatsLeft === 0 ? 0 : tier.priceCents * quantity;

  async function handleSubmit(e) {
    e.preventDefault();
    if (invalid || !tier || tier.seatsLeft === 0) return;
    setBusy(true);
    setError('');
    try {
      onBooked(await createBooking({ tierId, quantity }));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  async function handleJoinWaitlist(waitlistTier) {
    setBusy(true);
    setError('');
    setWaitlistMessages((current) => ({ ...current, [waitlistTier.id]: '' }));
    try {
      const result = await joinWaitlist({ tierId: waitlistTier.id, quantity });
      setWaitlistMessages((current) => ({
        ...current,
        [waitlistTier.id]: `You are on the waitlist at position ${result.position}.`,
      }));
    } catch (err) {
      setWaitlistMessages((current) => ({ ...current, [waitlistTier.id]: err.message }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Paper variant="outlined" component="form" onSubmit={handleSubmit} sx={{ p: 3, maxWidth: 560 }}>
      <Stack spacing={3}>
        <FormControl>
          <FormLabel id="tier-label">Ticket type</FormLabel>
          <RadioGroup
            aria-labelledby="tier-label"
            value={tierId}
            onChange={(e) => {
              setTierId(e.target.value);
              setQuantity(1);
            }}
          >
            {event.tiers.map((t) => (
              <FormControlLabel
                key={t.id}
                value={t.id}
                disabled={t.seatsLeft === 0}
                control={<Radio />}
                label={`${t.name} · ${formatMoney(t.priceCents)} · ${t.seatsLeft === 0 ? 'Sold out' : `${t.seatsLeft} left`}`}
              />
            ))}
          </RadioGroup>
        </FormControl>

        <TextField
          label="Quantity"
          type="number"
          value={quantity}
          onChange={(e) => setQuantity(Number(e.target.value))}
          error={invalid}
          helperText={`Choose 1 to ${max}`}
          slotProps={{ htmlInput: { min: 1, max } }}
          sx={{ maxWidth: 200 }}
        />

        {event.tiers.filter((t) => t.seatsLeft === 0).map((t) => (
          <Stack key={t.id} spacing={1}>
            <Button type="button" variant="outlined" disabled={busy || invalid} onClick={() => handleJoinWaitlist(t)}>
              Join waitlist · {t.name}
            </Button>
            {waitlistMessages[t.id] && <Alert severity={waitlistMessages[t.id].startsWith('You are') ? 'success' : 'info'}>{waitlistMessages[t.id]}</Alert>}
          </Stack>
        ))}

        {firstAvailable ? (
          <>
            <Typography variant="h6" aria-live="polite">
              Total: {formatMoney(totalCents)}
            </Typography>
            {error && <Alert severity="error">{error}</Alert>}
            <Button type="submit" variant="contained" size="large" disabled={invalid || busy || !tier || tier.seatsLeft === 0}>
              {busy ? 'Reserving…' : 'Book tickets'}
            </Button>
          </>
        ) : (
          <Alert severity="info">All ticket tiers are sold out. Join a waitlist above to be notified when seats are released.</Alert>
        )}
      </Stack>
    </Paper>
  );
}

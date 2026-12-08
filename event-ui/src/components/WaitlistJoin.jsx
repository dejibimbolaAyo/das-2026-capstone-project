import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Alert, Button, Paper, Stack, Typography } from '@mui/material';
import { joinWaitlist } from '../api/api.js';

// For every sold-out tier: a "Join waitlist" button. When a seat frees up, the
// first person in line is offered it and the seat is held for them.
export default function WaitlistJoin({ event }) {
  const soldOut = event.tiers.filter((t) => t.seatsLeft === 0);
  const [joined, setJoined] = useState({}); // tierId -> place in line
  const [error, setError] = useState('');

  if (soldOut.length === 0) return null;

  async function join(tier) {
    setError('');
    try {
      const entry = await joinWaitlist(tier.id, 1);
      setJoined((current) => ({ ...current, [tier.id]: entry.position }));
    } catch (err) {
      setError(
        err.code === 'ALREADY_ON_WAITLIST'
          ? 'You are already on the waitlist for this tier.'
          : err.code === 'NOT_SOLD_OUT'
            ? 'A seat just became free. Refresh the page and book it.'
            : err.message,
      );
    }
  }

  return (
    <Paper variant="outlined" sx={{ p: 3, maxWidth: 560 }}>
      <Stack spacing={2}>
        <Typography variant="h6" component="h2">
          Sold out? Join the waitlist
        </Typography>
        {soldOut.map((tier) => (
          <Stack key={tier.id} direction="row" spacing={2} sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <Typography>{tier.name} · sold out</Typography>
            {joined[tier.id] ? (
              <Typography color="success.main" role="status">
                You are number {joined[tier.id]} in line
              </Typography>
            ) : (
              <Button variant="outlined" onClick={() => join(tier)}>
                Join waitlist
              </Button>
            )}
          </Stack>
        ))}
        {error && <Alert severity="warning">{error}</Alert>}
        {Object.keys(joined).length > 0 && (
          <Button component={RouterLink} to="/tickets" sx={{ alignSelf: 'flex-start' }}>
            See my place in line
          </Button>
        )}
      </Stack>
    </Paper>
  );
}

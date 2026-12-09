import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Alert, Button, Chip, Paper, Stack, Typography } from '@mui/material';
import { useMyBookings } from '../hooks/useMyBookings.js';
import { formatCountdown, formatDate, formatMoney } from '../lib/format.js';
import { acceptWaitlistOffer, cancelBooking, listWaitlist, previewCancel } from '../api/api.js';

const STATUS_COLOR = { paid: 'success', checked_in: 'success', pending: 'warning', cancelled: 'default', refunded: 'default' };

export default function MyTickets() {
  const { bookings, status, error } = useMyBookings();
  const [offers, setOffers] = useState([]);
  const [actionError, setActionError] = useState('');
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    listWaitlist().then(({ entries }) => setOffers(entries.filter((entry) => entry.offer))).catch(() => {});
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  async function handleCancel(reference) {
    setActionError('');
    try {
      const preview = await previewCancel(reference);
      const confirmed = window.confirm(`Refund amount: ${formatMoney(preview.refundCents)}. Confirm cancellation?`);
      if (!confirmed) return;
      await cancelBooking(reference);
      window.location.reload();
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function handleAccept(offerId) {
    setActionError('');
    try {
      await acceptWaitlistOffer(offerId);
      window.location.reload();
    } catch (err) {
      setActionError(err.message);
    }
  }

  return (
    <Stack spacing={3}>
      <Typography variant="h4" component="h1">
        My tickets
      </Typography>

      {status === 'loading' && <Typography role="status">Loading your tickets…</Typography>}
      {status === 'error' && <Alert severity="error">Could not load your tickets. {error}</Alert>}
      {status === 'empty' && (
        <Stack spacing={2} sx={{ alignItems: 'flex-start' }}>
          <Typography role="status">You have no tickets yet.</Typography>
          <Button component={RouterLink} to="/" variant="contained">
            Find an event
          </Button>
        </Stack>
      )}

      {actionError && <Alert severity="error">{actionError}</Alert>}

      {offers.length > 0 && (
        <Stack spacing={2}>
          {offers.map((offer) => {
            const seconds = Math.ceil((new Date(offer.expiresAt).getTime() - now) / 1000);
            return (
              <Alert
                key={offer.id}
                severity="warning"
                action={<Button color="inherit" disabled={seconds <= 0} onClick={() => handleAccept(offer.id)}>Accept</Button>}
              >
                Seat offer · {formatCountdown(seconds)} remaining
              </Alert>
            );
          })}
        </Stack>
      )}

      {status === 'ready' && (
        <Stack component="ul" spacing={2} sx={{ listStyle: 'none', p: 0, m: 0 }}>
          {bookings.map((b) => (
            <Paper key={b.reference} component="li" variant="outlined" sx={{ p: 2 }}>
              <Stack direction="row" spacing={2} sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <Typography variant="h6" component="h2">
                    {b.event.title}
                  </Typography>
                  <Typography color="text.secondary">
                    {b.event.venue}, {b.event.city} · {formatDate(b.event.startsAt)}
                  </Typography>
                  <Typography sx={{ mt: 1 }}>
                    {b.quantity} × {b.tierName} · {formatMoney(b.amountCents)}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    Reference <strong>{b.reference}</strong>
                  </Typography>
                  {(b.status === 'paid' || b.status === 'checked_in') && b.ticketCode && (
                    <Stack spacing={1} sx={{ mt: 2, maxWidth: 520 }}>
                      <Typography variant="subtitle2">QR ticket code</Typography>
                      <img
                        src={`https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(b.ticketCode)}`}
                        alt="Signed ticket QR code"
                        style={{ width: 220, height: 220, border: '1px solid #ddd' }}
                      />
                      <Typography variant="body2" sx={{ wordBreak: 'break-all', fontFamily: 'monospace' }}>{b.ticketCode}</Typography>
                      <Button
                        size="small"
                        variant="outlined"
                        onClick={() => navigator.clipboard?.writeText(b.ticketCode)}
                      >Copy ticket code</Button>
                    </Stack>
                  )}
                </div>
                <Stack spacing={1} sx={{ alignItems: 'flex-end' }}>
                  <Chip label={b.status} color={STATUS_COLOR[b.status] ?? 'default'} size="small" />
                  {(b.status === 'pending' || b.status === 'paid') && (
                    <Button size="small" color="error" variant="outlined" onClick={() => handleCancel(b.reference)}>
                      Cancel
                    </Button>
                  )}
                </Stack>
              </Stack>
            </Paper>
          ))}
        </Stack>
      )}
    </Stack>
  );
}

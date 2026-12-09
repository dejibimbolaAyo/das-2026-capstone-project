import { useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { Alert, Button, Chip, Paper, Stack, Typography } from '@mui/material';
import CancelDialog from '../components/CancelDialog.jsx';
import TicketQr from '../components/TicketQr.jsx';
import WaitlistOffers from '../components/WaitlistOffers.jsx';
import { useMyBookings } from '../hooks/useMyBookings.js';
import { useMyWaitlist } from '../hooks/useMyWaitlist.js';
import { formatDate, formatMoney } from '../lib/format.js';

const STATUS_COLOR = { paid: 'success', checked_in: 'success', pending: 'warning', cancelled: 'default', refunded: 'default' };

export default function MyTickets() {
  const { bookings, status, error, reload } = useMyBookings();
  const waitlist = useMyWaitlist();
  const navigate = useNavigate();
  const [cancelling, setCancelling] = useState(null);
  const [showingQr, setShowingQr] = useState(null); // the reference whose QR is open

  return (
    <Stack spacing={3}>
      <Typography variant="h4" component="h1">
        My tickets
      </Typography>

      <WaitlistOffers entries={waitlist.entries} onChanged={() => { waitlist.reload(); reload(); }} />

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
                </div>
                <Chip label={b.status} color={STATUS_COLOR[b.status] ?? 'default'} size="small" />
              </Stack>
              {b.refundCents > 0 && (
                <Typography variant="body2" sx={{ mt: 1 }}>
                  Refunded {formatMoney(b.refundCents)}
                </Typography>
              )}
              {(b.status === 'paid' || b.status === 'checked_in') && (
                <Stack spacing={1} sx={{ mt: 2, alignItems: 'flex-start' }}>
                  <Button
                    variant="outlined"
                    size="small"
                    aria-expanded={showingQr === b.reference}
                    onClick={() => setShowingQr(showingQr === b.reference ? null : b.reference)}
                  >
                    {showingQr === b.reference ? 'Hide QR code' : 'Show QR code'}
                  </Button>
                  {showingQr === b.reference && <TicketQr reference={b.reference} />}
                </Stack>
              )}
              {b.checkedInAt && (
                <Typography variant="body2" sx={{ mt: 1 }}>
                  Checked in {formatDate(b.checkedInAt)}
                </Typography>
              )}
              {(b.status === 'pending' || b.status === 'paid') && (
                <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
                  {b.status === 'pending' && (
                    <Button variant="contained" size="small" onClick={() => navigate(`/events/${b.eventId}`, { state: { booking: b } })}>
                      Pay now
                    </Button>
                  )}
                  <Button color="error" size="small" onClick={() => setCancelling(b)}>
                    Cancel
                  </Button>
                </Stack>
              )}
            </Paper>
          ))}
        </Stack>
      )}
      {cancelling && (
        <CancelDialog
          booking={cancelling}
          onClose={() => setCancelling(null)}
          onCancelled={() => {
            setCancelling(null);
            reload();
            waitlist.reload();
          }}
        />
      )}
    </Stack>
  );
}

import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
  Alert,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Paper,
  Stack,
  Tab,
  Tabs,
  Typography,
} from '@mui/material';
import { useMyBookings } from '../hooks/useMyBookings.js';
import { formatDate, formatMoney } from '../lib/format.js';
import TicketQrCode from '../components/TicketQrCode.jsx';
import {
  acceptWaitlistOffer,
  cancelBooking,
  listMyWaitlist,
  refundPreview,
} from '../api/api.js';
import { useCountdown } from '../hooks/useCountdown.js';

const STATUS_COLOR = { paid: 'success', checked_in: 'success', pending: 'warning', cancelled: 'default', refunded: 'default' };

function WaitlistOffer({ entry, onAccepted }) {
  const seconds = useCountdown(entry.offerExpiresAt);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function accept() {
    setBusy(true);
    setError('');
    try {
      await acceptWaitlistOffer(entry.id);
      onAccepted();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Alert
      severity="warning"
      action={
        <Button color="inherit" size="small" disabled={busy || seconds === 0} onClick={accept}>
          {busy ? 'Accepting…' : seconds === 0 ? 'Expired' : 'Accept'}
        </Button>
      }
    >
      A seat is available · {seconds > 0 ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} remaining` : 'Offer expired'}
      {error && <Typography variant="body2">{error}</Typography>}
    </Alert>
  );
}

export default function MyTickets() {
  const { bookings, status, error } = useMyBookings();
  const [tab, setTab] = useState(0);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [preview, setPreview] = useState(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState('');
  const [waitlist, setWaitlist] = useState([]);

  useEffect(() => {
    listMyWaitlist().then((data) => setWaitlist(data.entries ?? [])).catch(() => setWaitlist([]));
  }, []);

  async function openCancel(booking) {
    setCancelTarget(booking);
    setCancelError('');
    setPreview(null);
    try {
      if (booking.status === 'paid') setPreview(await refundPreview(booking.reference));
    } catch (err) {
      setCancelError(err.message);
    }
  }

  async function confirmCancel() {
    setCancelBusy(true);
    setCancelError('');
    try {
      await cancelBooking(cancelTarget.reference);
      setCancelTarget(null);
      window.location.reload();
    } catch (err) {
      setCancelError(err.message);
      setCancelBusy(false);
    }
  }

  function downloadCalendar(booking) {
    const start = new Date(booking.event.startsAt);
    const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
    const stamp = (date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    const calendar = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT',
      `UID:${booking.reference}@event-tickets`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`,
      `SUMMARY:${booking.event.title}`, `LOCATION:${booking.event.venue}, ${booking.event.city}`,
      'END:VEVENT', 'END:VCALENDAR',
    ].join('\r\n');
    const url = URL.createObjectURL(new Blob([calendar], { type: 'text/calendar' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${booking.reference}.ics`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function filteredBookings() {
    if (tab === 1) return bookings.filter((booking) => ['pending', 'paid', 'checked_in'].includes(booking.status));
    if (tab === 2) return bookings.filter((booking) => ['cancelled', 'refunded'].includes(booking.status));
    return bookings;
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

      {waitlist.some((entry) => entry.status === 'offered') && (
        <Stack spacing={1}>
          {waitlist.filter((entry) => entry.status === 'offered').map((entry) => (
            <WaitlistOffer key={entry.id} entry={entry} onAccepted={() => window.location.reload()} />
          ))}
        </Stack>
      )}

      {status === 'ready' && (
        <>
          <Tabs value={tab} onChange={(_, value) => setTab(value)} variant="scrollable">
            <Tab label={`All (${bookings.length})`} />
            <Tab label="Upcoming" />
            <Tab label="Cancelled" />
          </Tabs>
          {filteredBookings().length === 0 ? (
            <Typography color="text.secondary">No tickets in this view.</Typography>
          ) : (
            <Stack component="ul" spacing={2} sx={{ listStyle: 'none', p: 0, m: 0 }}>
              {filteredBookings().map((b) => (
                <Paper key={b.reference} component="li" variant="outlined" sx={{ p: 2 }}>
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <Typography variant="h6" component="h2">{b.event.title}</Typography>
                      <Typography color="text.secondary">
                        {b.event.venue}, {b.event.city} · {formatDate(b.event.startsAt)}
                      </Typography>
                      <Typography sx={{ mt: 1 }}>
                        {b.quantity} × {b.tierName} · {formatMoney(b.amountCents)}
                      </Typography>
                      {b.refundCents != null && (
                        <Typography variant="body2" color="text.secondary">
                          Refund: {formatMoney(b.refundCents)}
                        </Typography>
                      )}
                      <Typography variant="body2" color="text.secondary">
                        Reference <strong>{b.reference}</strong>
                      </Typography>
                      {b.status === 'paid' && b.ticketCode && <TicketQrCode value={b.ticketCode} />}
                    </div>
                    <Chip label={b.status} color={STATUS_COLOR[b.status] ?? 'default'} size="small" />
                  </Stack>
                  {['pending', 'paid'].includes(b.status) && (
                    <Stack direction="row" spacing={1} sx={{ mt: 2, flexWrap: 'wrap' }}>
                      {b.status === 'paid' && <Button size="small" variant="outlined" onClick={() => downloadCalendar(b)}>Add to calendar</Button>}
                      <Button size="small" color="error" onClick={() => openCancel(b)}>Cancel</Button>
                    </Stack>
                  )}
                </Paper>
              ))}
            </Stack>
          )}
        </>
      )}

      <Dialog open={Boolean(cancelTarget)} onClose={() => !cancelBusy && setCancelTarget(null)}>
        <DialogTitle>Cancel booking</DialogTitle>
        <DialogContent>
          <Stack spacing={1}>
            <Typography>
              Cancel <strong>{cancelTarget?.reference}</strong>?
            </Typography>
            {preview && (
              <Alert severity="info">
                Estimated refund: <strong>{formatMoney(preview.amountCents)}</strong>
              </Alert>
            )}
            {cancelError && <Alert severity="error">{cancelError}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCancelTarget(null)} disabled={cancelBusy}>Keep booking</Button>
          <Button color="error" variant="contained" onClick={confirmCancel} disabled={cancelBusy}>
            {cancelBusy ? 'Cancelling…' : 'Confirm cancellation'}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}

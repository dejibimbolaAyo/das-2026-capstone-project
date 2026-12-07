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
  Typography,
} from '@mui/material';
import { acceptWaitlistOffer, cancelBooking, listMyBookings, listMyWaitlist } from '../api/api.js';
import { useMyBookings } from '../hooks/useMyBookings.js';
import { formatCountdown, formatDate, formatMoney } from '../lib/format.js';

const STATUS_COLOR = { paid: 'success', checked_in: 'success', pending: 'warning', cancelled: 'default', refunded: 'default' };
const DAY_MS = 24 * 60 * 60 * 1000;

function refundPreview(booking, currentTime) {
  const days = (new Date(booking.event.startsAt).getTime() - currentTime) / DAY_MS;
  const percentage = days >= 7 ? 100 : days >= 2 ? 50 : 0;
  return { percentage, amount: Math.floor(booking.amountCents * percentage / 100) };
}

export default function MyTickets() {
  const { bookings: initialBookings, status, error } = useMyBookings();
  const [bookings, setBookings] = useState([]);
  const [entries, setEntries] = useState([]);
  const [waitlistError, setWaitlistError] = useState('');
  const [dialogBooking, setDialogBooking] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [currentTime, setCurrentTime] = useState(Date.now());

  useEffect(() => setBookings(initialBookings), [initialBookings]);

  async function refresh() {
    const [bookingResult, waitlistResult] = await Promise.all([listMyBookings(), listMyWaitlist()]);
    setBookings(bookingResult.bookings);
    setEntries(waitlistResult.entries);
  }

  useEffect(() => {
    let active = true;
    listMyWaitlist()
      .then(({ entries: result }) => { if (active) setEntries(result); })
      .catch((err) => { if (active) setWaitlistError(err.message); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  async function confirmCancel() {
    if (!dialogBooking) return;
    setBusy(true);
    setNotice('');
    try {
      const result = await cancelBooking(dialogBooking.reference);
      setBookings((current) => current.map((item) => item.reference === result.reference ? { ...item, ...result } : item));
      setNotice(result.status === 'refunded'
        ? `Booking cancelled. Refund: ${formatMoney(result.refundCents)} (${result.refundPercentage}%).`
        : 'Booking cancelled and its seats released.');
      setDialogBooking(null);
    } catch (err) {
      setNotice(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function acceptOffer(entry) {
    setBusy(true);
    setNotice('');
    try {
      const booking = await acceptWaitlistOffer(entry.id);
      await refresh();
      setNotice(`Offer accepted. Booking reference: ${booking.reference}. Complete payment before the hold expires.`);
    } catch (err) {
      setNotice(err.message);
      try { await refresh(); } catch { /* keep the original error visible */ }
    } finally {
      setBusy(false);
    }
  }

  const canCancel = (booking) =>
    ['pending', 'paid'].includes(booking.status) && new Date(booking.event.startsAt).getTime() > currentTime;

  return (
    <Stack spacing={3}>
      <Typography variant="h4" component="h1">My tickets</Typography>

      {notice && <Alert severity="info">{notice}</Alert>}
      {status === 'loading' && <Typography role="status">Loading your tickets…</Typography>}
      {status === 'error' && <Alert severity="error">Could not load your tickets. {error}</Alert>}
      {status === 'empty' && bookings.length === 0 && (
        <Stack spacing={2} sx={{ alignItems: 'flex-start' }}>
          <Typography role="status">You have no tickets yet.</Typography>
          <Button component={RouterLink} to="/" variant="contained">Find an event</Button>
        </Stack>
      )}

      {bookings.length > 0 && (
        <Stack spacing={2}>
          {bookings.map((b) => (
            <Paper key={b.reference} component="article" variant="outlined" sx={{ p: 2 }}>
              <Stack direction="row" spacing={2} sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <Typography variant="h6" component="h2">{b.event.title}</Typography>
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
              {canCancel(b) && (
                <Button sx={{ mt: 2 }} color="error" variant="outlined" onClick={() => setDialogBooking(b)}>
                  Cancel booking
                </Button>
              )}
            </Paper>
          ))}
        </Stack>
      )}

      <Stack spacing={2}>
        <Typography variant="h5" component="h2">Waitlist offers</Typography>
        {waitlistError && <Alert severity="error">{waitlistError}</Alert>}
        {entries.length === 0 && !waitlistError && <Typography color="text.secondary">You have no active waitlist entries.</Typography>}
        {entries.map((entry) => {
          const seconds = entry.status === 'offered'
            ? Math.max(0, Math.ceil((new Date(entry.offerExpiresAt).getTime() - currentTime) / 1000))
            : null;
          return (
            <Paper key={entry.id} variant="outlined" sx={{ p: 2 }}>
              <Stack direction="row" spacing={2} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                <div>
                  <Typography fontWeight={600}>{entry.quantity} ticket(s) · {entry.status === 'offered' ? 'Offer available' : 'Waiting in queue'}</Typography>
                  {entry.status === 'offered' && (
                    <Typography role="timer" color={seconds === 0 ? 'error' : 'text.secondary'}>
                      {seconds === 0 ? 'Offer expired' : `Offer expires in ${formatCountdown(seconds)}`}
                    </Typography>
                  )}
                </div>
                {entry.status === 'offered' && (
                  <Button variant="contained" disabled={busy || seconds === 0} onClick={() => acceptOffer(entry)}>
                    Accept offer
                  </Button>
                )}
              </Stack>
            </Paper>
          );
        })}
      </Stack>

      <Dialog open={Boolean(dialogBooking)} onClose={() => !busy && setDialogBooking(null)}>
        <DialogTitle>Confirm booking cancellation</DialogTitle>
        <DialogContent>
          {dialogBooking && (
            <Stack spacing={1} sx={{ pt: 1 }}>
              {dialogBooking.status === 'paid' ? (
                <>
                  <Typography>Refund policy for this event:</Typography>
                  <Typography variant="h5">{formatMoney(refundPreview(dialogBooking, currentTime).amount)}</Typography>
                  <Typography color="text.secondary">
                    {refundPreview(dialogBooking, currentTime).percentage}% of the original payment. Seats will be released after cancellation.
                  </Typography>
                </>
              ) : (
                <Typography>No payment has been taken. Cancelling will release your held seats.</Typography>
              )}
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button disabled={busy} onClick={() => setDialogBooking(null)}>Keep booking</Button>
          <Button color="error" variant="contained" disabled={busy} onClick={confirmCancel}>
            {busy ? 'Cancelling…' : 'Confirm cancellation'}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}

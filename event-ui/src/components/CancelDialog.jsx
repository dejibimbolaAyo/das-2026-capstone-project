import { useEffect, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import { cancelBooking, refundPreview } from '../api/api.js';
import { formatMoney } from '../lib/format.js';

// Show what cancelling would pay back BEFORE the person confirms.
// The preview asks the server, so the screen never repeats the refund rules.
export default function CancelDialog({ booking, onClose, onCancelled }) {
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let ignore = false;
    refundPreview(booking.reference)
      .then((result) => {
        if (!ignore) setPreview(result);
      })
      .catch((err) => {
        if (!ignore) setError(err.code === 'EVENT_STARTED' ? 'This event has already started, so it cannot be cancelled.' : err.message);
      });
    return () => {
      ignore = true;
    };
  }, [booking.reference]);

  async function confirm() {
    setBusy(true);
    setError('');
    try {
      await cancelBooking(booking.reference);
      onCancelled();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose}>
      <DialogTitle>Cancel this booking?</DialogTitle>
      <DialogContent>
        {!preview && !error && <Typography role="status">Checking the refund…</Typography>}
        {preview && preview.status === 'pending' && (
          <Typography>This booking is not paid yet. Cancelling gives the seats back. Nothing is charged.</Typography>
        )}
        {preview && preview.status !== 'pending' && (
          <>
            <Typography>You paid {formatMoney(preview.amountCents)}.</Typography>
            <Typography variant="h6" sx={{ mt: 1 }}>
              {preview.refundCents > 0
                ? `You will get ${formatMoney(preview.refundCents)} back (${preview.percent}%).`
                : 'You will get nothing back: the event is too close.'}
            </Typography>
            <Typography color="text.secondary" variant="body2" sx={{ mt: 1 }}>
              7 days or more before the event: 100%. 2 days or more: 50%. Less than that: 0%.
            </Typography>
          </>
        )}
        {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Keep my booking
        </Button>
        <Button color="error" variant="contained" onClick={confirm} disabled={!preview || busy}>
          {busy ? 'Cancelling…' : 'Yes, cancel'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

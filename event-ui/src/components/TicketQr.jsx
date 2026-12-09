import { useEffect, useState } from 'react';
import { Alert, Stack, Typography } from '@mui/material';
import { getTicket } from '../api/api.js';
import QrCode from './QrCode.jsx';

// Asks the server for the signed code of ONE paid booking and shows it as a QR.
// The code holds only the booking reference: no name and no email.
export default function TicketQr({ reference }) {
  const [state, setState] = useState({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    getTicket(reference)
      .then((ticket) => !cancelled && setState({ status: 'ready', code: ticket.code }))
      .catch((error) => !cancelled && setState({ status: 'error', message: error.message }));
    return () => {
      cancelled = true;
    };
  }, [reference]);

  if (state.status === 'loading') return <Typography role="status">Loading your QR code…</Typography>;
  if (state.status === 'error') return <Alert severity="error">Could not load the QR code. {state.message}</Alert>;
  return (
    <Stack spacing={1} sx={{ alignItems: 'flex-start' }}>
      <QrCode text={state.code} label={`QR code for booking ${reference}`} />
      <Typography variant="body2" color="text.secondary">
        Show this at the door. Do not share a photo of it: whoever scans it first is admitted.
      </Typography>
    </Stack>
  );
}

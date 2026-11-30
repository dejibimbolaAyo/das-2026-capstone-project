import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Alert, Stack, Typography } from '@mui/material';

export default function TicketQrCode({ value }) {
  const [image, setImage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setImage('');
    setError('');
    QRCode.toDataURL(value, { errorCorrectionLevel: 'M', margin: 2, width: 220 })
      .then((dataUrl) => {
        if (active) setImage(dataUrl);
      })
      .catch((cause) => {
        if (active) setError(`Could not create ticket QR code: ${cause.message}`);
      });
    return () => {
      active = false;
    };
  }, [value]);

  if (error) return <Alert severity="error">{error}</Alert>;
  return (
    <Stack spacing={1} sx={{ alignItems: 'flex-start', mt: 2 }}>
      <Typography variant="subtitle2">Present this QR code at the event</Typography>
      {image ? (
        <img src={image} alt="QR code for your paid ticket" width="220" height="220" />
      ) : (
        <Typography role="status">Creating your ticket QR code…</Typography>
      )}
    </Stack>
  );
}

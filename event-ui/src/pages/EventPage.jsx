import { useState } from 'react';
import { Link as RouterLink, useLocation, useParams } from 'react-router-dom';
import { Alert, Box, Button, Stack, Typography } from '@mui/material';
import Checkout from '../components/Checkout.jsx';
import TicketForm from '../components/TicketForm.jsx';
import WaitlistJoin from '../components/WaitlistJoin.jsx';
import { useAuth } from '../auth/AuthContext.jsx';
import { useEvent } from '../hooks/useEvent.js';
import { formatDate } from '../lib/format.js';

export default function EventPage() {
  const { id } = useParams();
  const { event, status } = useEvent(id);
  const { user } = useAuth();
  const location = useLocation();
  // "Pay now" on My tickets, or accepting a waitlist offer, arrives with a booking.
  const [booking, setBooking] = useState(location.state?.booking ?? null);

  if (status === 'loading') return <Typography role="status">Loading event…</Typography>;
  if (status === 'notfound') return <Alert severity="warning">That event does not exist.</Alert>;
  if (status === 'error') return <Alert severity="error">Could not load this event. Please try again.</Alert>;

  return (
    <Stack spacing={3}>
      <Button component={RouterLink} to="/" sx={{ alignSelf: 'flex-start' }}>
        ← All events
      </Button>
      <Box>
        <Typography variant="h4" component="h1">
          {event.title}
        </Typography>
        <Typography color="text.secondary">
          {event.venue}, {event.city} · {formatDate(event.startsAt)}
        </Typography>
      </Box>

      {!user ? (
        <Alert
          severity="info"
          action={<Button color="inherit" component={RouterLink} to="/login" state={{ from: `/events/${id}` }}>Log in to book</Button>}
        >
          Log in or create an account to buy tickets.
        </Alert>
      ) : user.role !== 'attendee' ? (
        <Alert severity="info">You are logged in as {user.role}. Only attendee accounts can buy tickets.</Alert>
      ) : booking ? (
        <Checkout booking={booking} event={event} onRestart={() => setBooking(null)} />
      ) : (
        <>
          <TicketForm event={event} onBooked={setBooking} />
          <WaitlistJoin event={event} />
        </>
      )}
    </Stack>
  );
}

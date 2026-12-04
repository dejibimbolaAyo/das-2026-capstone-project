import { Link as RouterLink, Route, Routes } from 'react-router-dom';
import { Alert, AppBar, Box, Button, Container, Toolbar, Typography } from '@mui/material';
import { useAuth } from './auth/AuthContext.jsx';
import RequireRole from './auth/RequireRole.jsx';
import EventPage from './pages/EventPage.jsx';
import Home from './pages/Home.jsx';
import Login from './pages/Login.jsx';
import MyTickets from './pages/MyTickets.jsx';
import Organizer from './pages/Organizer.jsx';
import Staff from './pages/Staff.jsx';

// Which links each role sees. The server still checks every request; this is just good manners.
const LINKS = {
  attendee: [{ to: '/tickets', label: 'My tickets' }],
  organizer: [{ to: '/organizer', label: 'My events' }],
  staff: [{ to: '/staff', label: 'Check-in' }],
};

function NavBar() {
  const { user, logout } = useAuth();
  return (
    <AppBar position="static">
      <Toolbar sx={{ gap: 1 }}>
        <Typography
          variant="subtitle1"
          component={RouterLink}
          to="/"
          sx={{ color: 'inherit', textDecoration: 'none', mr: 2, display: 'flex', alignItems: 'center', gap: 1, fontWeight: 800 }}
        >
          <Box
            component="span"
            aria-hidden="true"
            sx={{
              display: 'grid',
              placeItems: 'center',
              width: 34,
              height: 34,
              borderRadius: 2,
              bgcolor: 'rgba(255,255,255,.17)',
              border: '1px solid rgba(255,255,255,.3)',
              fontSize: 17,
            }}
          >
            E
          </Box>
          Event Tickets
        </Typography>
        {user && LINKS[user.role]?.map((link) => (
          <Button key={link.to} color="inherit" component={RouterLink} to={link.to} sx={{ '&:hover': { bgcolor: 'rgba(255,255,255,.13)' } }}>
            {link.label}
          </Button>
        ))}
        <Box sx={{ flexGrow: 1 }} />
        {user ? (
          <>
            <Typography variant="body2" sx={{ mr: 1, display: { xs: 'none', sm: 'block' } }}>
              {user.name} · {user.role}
            </Typography>
            <Button color="inherit" onClick={logout} sx={{ '&:hover': { bgcolor: 'rgba(255,255,255,.13)' } }}>
              Log out
            </Button>
          </>
        ) : (
          <Button color="inherit" component={RouterLink} to="/login" sx={{ '&:hover': { bgcolor: 'rgba(255,255,255,.13)' } }}>
            Log in
          </Button>
        )}
      </Toolbar>
    </AppBar>
  );
}

export default function App() {
  const { expired } = useAuth();
  return (
    <>
      <NavBar />
      <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
        {expired && (
          <Alert severity="info" sx={{ mb: 3 }}>
            Your session ended. Please log in again.
          </Alert>
        )}
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/events/:id" element={<EventPage />} />
          <Route path="/login" element={<Login />} />
          <Route path="/tickets" element={<RequireRole roles={['attendee']}><MyTickets /></RequireRole>} />
          <Route path="/organizer" element={<RequireRole roles={['organizer']}><Organizer /></RequireRole>} />
          <Route path="/staff" element={<RequireRole roles={['staff']}><Staff /></RequireRole>} />
          <Route path="*" element={<Typography>Page not found.</Typography>} />
        </Routes>
      </Container>
      <Box component="footer" sx={{ borderTop: 1, borderColor: 'divider', py: 3, textAlign: 'center', color: 'text.secondary' }}>
        <Typography variant="body2">Event Tickets · Secure mock bookings for the 2026 capstone</Typography>
      </Box>
    </>
  );
}

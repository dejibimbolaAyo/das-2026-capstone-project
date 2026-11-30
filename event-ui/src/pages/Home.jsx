import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Select,
  Skeleton,
  Stack,
  Switch,
  TextField,
  Typography,
  Paper,
} from '@mui/material';
import EventCard from '../components/EventCard.jsx';
import { useEvents } from '../hooks/useEvents.js';

const CITIES = ['Lagos', 'Abuja', 'Ibadan', 'Port Harcourt'];

// One place decides what the results area shows: loading, error, empty or the list.
function Results({ events, total, status, error, hasMore, loadMore, loadingMore, loadMoreError }) {
  if (status === 'loading') {
    return (
      <Box>
        <Typography role="status" color="text.secondary" sx={{ mb: 2 }}>
          Loading events…
        </Typography>
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: 'repeat(3, 1fr)' } }}>
          {[1, 2, 3].map((n) => (
            <Skeleton key={n} variant="rounded" height={170} />
          ))}
        </Box>
      </Box>
    );
  }
  if (status === 'error') return <Alert severity="error">Could not load events. {error}</Alert>;
  if (status === 'empty') return <Typography role="status">No events match. Try clearing a filter.</Typography>;

  return (
    <Stack spacing={2}>
      <Typography role="status" color="text.secondary">
        Showing {events.length.toLocaleString()} of {total.toLocaleString()} events
      </Typography>
      <Box
        component="ul"
        sx={{
          display: 'grid',
          gap: 2,
          gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: 'repeat(3, 1fr)' },
          listStyle: 'none',
          p: 0,
          m: 0,
        }}
      >
        {events.map((event) => (
          <li key={event.id}>
            <EventCard event={event} />
          </li>
        ))}
      </Box>
      {loadMoreError && <Alert severity="error">Could not load more. {loadMoreError}</Alert>}
      {hasMore && (
        <Button variant="outlined" onClick={loadMore} disabled={loadingMore} sx={{ alignSelf: 'center' }}>
          {loadingMore ? 'Loading…' : 'Load more'}
        </Button>
      )}
    </Stack>
  );
}

export default function Home() {
  const [q, setQ] = useState('');
  const [city, setCity] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [sort, setSort] = useState('date');
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const maxPriceCents = maxPrice === '' ? undefined : Math.round(Number(maxPrice) * 100);
  const list = useEvents({ q, city, from, to, maxPriceCents: Number.isFinite(maxPriceCents) ? maxPriceCents : undefined, onlyAvailable, sort });

  function clearFilters() {
    setQ('');
    setCity('');
    setFrom('');
    setTo('');
    setMaxPrice('');
    setOnlyAvailable(false);
  }

  return (
    <Stack spacing={3}>
      <Paper
        sx={{
          p: { xs: 3, md: 5 },
          background: 'linear-gradient(135deg, #0B7A41 0%, #063d24 100%)',
          color: 'white',
        }}
      >
        <Typography variant="h3" component="h1" sx={{ mb: 1, fontSize: { xs: 32, md: 44 } }}>
          Find your next experience
        </Typography>
        <Typography color="rgba(255,255,255,.78)">Discover events, reserve tickets, and keep every QR ticket in one place.</Typography>
      </Paper>

      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ alignItems: { md: 'center' } }}>
        <TextField
          label="Search events"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          sx={{ flex: 1 }}
        />
        <FormControl sx={{ minWidth: 170 }}>
          <InputLabel id="city-label">City</InputLabel>
          <Select labelId="city-label" label="City" value={city} onChange={(e) => setCity(e.target.value)}>
            <MenuItem value="">All cities</MenuItem>
            {CITIES.map((c) => (
              <MenuItem key={c} value={c}>
                {c}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl sx={{ minWidth: 170 }}>
          <InputLabel id="sort-label">Sort by</InputLabel>
          <Select labelId="sort-label" label="Sort by" value={sort} onChange={(e) => setSort(e.target.value)}>
            <MenuItem value="date">Date</MenuItem>
            <MenuItem value="price">Price</MenuItem>
            <MenuItem value="availability">Availability</MenuItem>
          </Select>
        </FormControl>
        <FormControlLabel
          control={<Switch checked={onlyAvailable} onChange={(e) => setOnlyAvailable(e.target.checked)} />}
          label="Only available"
        />
        <Button variant="text" onClick={clearFilters}>Clear filters</Button>
      </Stack>

      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
        <TextField
          label="From date"
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
          sx={{ flex: 1 }}
        />
        <TextField
          label="To date"
          type="date"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
          sx={{ flex: 1 }}
        />
        <TextField
          label="Maximum price (₦)"
          type="number"
          value={maxPrice}
          onChange={(e) => setMaxPrice(e.target.value)}
          sx={{ flex: 1 }}
        />
      </Stack>

      <Results {...list} />
    </Stack>
  );
}

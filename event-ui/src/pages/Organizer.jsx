import { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Paper, Stack, TextField, Typography } from '@mui/material';
import { addTier, createEvent, listMyEvents, publishEvent, unpublishEvent, uploadEventImage } from '../api/api.js';
import { formatDate, formatMoney, parseMoneyToCents } from '../lib/format.js';
import EventCover from '../components/EventCover.jsx';

const EMPTY_EVENT = { title: '', city: '', venue: '', startsAt: '' };
const MAX_EVENT_IMAGE_BYTES = 2 * 1024 * 1024;
const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function readImageAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(new Error('Could not read the selected image'));
    reader.readAsDataURL(file);
  });
}

function NewEventForm({ onCreated }) {
  const [form, setForm] = useState(EMPTY_EVENT);
  const [imageFile, setImageFile] = useState(null);
  const [imageBase64, setImageBase64] = useState('');
  const [imagePreview, setImagePreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  async function handleSubmit(e) {
    e.preventDefault();
    if (imageFile && !imageBase64) {
      setError('Wait for the cover image preview to finish loading.');
      return;
    }
    setBusy(true);
    setError('');
    let createdEvent;
    try {
      // <input type="datetime-local"> gives local time with no zone. The API wants an exact instant.
      createdEvent = await createEvent({ ...form, startsAt: new Date(form.startsAt).toISOString() });
      setForm(EMPTY_EVENT);
      setImageFile(null);
      setImageBase64('');
      setImagePreview('');
      if (imageFile) {
        await uploadEventImage(createdEvent.id, {
          contentType: imageFile.type,
          base64: imageBase64,
        });
      }
      onCreated();
    } catch (err) {
      setError(
        createdEvent
          ? `Draft created, but its cover image could not be uploaded: ${err.message}`
          : err.message,
      );
      if (createdEvent) onCreated();
    } finally {
      setBusy(false);
    }
  }

  async function chooseImage(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
      setError('Choose a JPG, PNG, or WebP image.');
      event.target.value = '';
      return;
    }
    if (file.size > MAX_EVENT_IMAGE_BYTES) {
      setError('Image must be 2 MB or smaller.');
      event.target.value = '';
      return;
    }
    setError('');
    setImageFile(file);
    setImageBase64('');
    setImagePreview('');
    try {
      const base64 = await readImageAsBase64(file);
      setImageBase64(base64);
      setImagePreview(`data:${file.type};base64,${base64}`);
    } catch (err) {
      setImageFile(null);
      setError(err.message);
    }
    event.target.value = '';
  }

  return (
    <Paper variant="outlined" component="form" onSubmit={handleSubmit} sx={{ p: 3 }}>
      <Stack spacing={2}>
        <Typography variant="h6" component="h2">
          New event
        </Typography>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField label="Title" value={form.title} onChange={set('title')} required sx={{ flex: 2 }} />
          <TextField label="City" value={form.city} onChange={set('city')} required sx={{ flex: 1 }} />
        </Stack>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField label="Venue" value={form.venue} onChange={set('venue')} sx={{ flex: 2 }} />
          <TextField
            label="Starts"
            type="datetime-local"
            value={form.startsAt}
            onChange={set('startsAt')}
            required
            slotProps={{ inputLabel: { shrink: true } }}
            sx={{ flex: 1 }}
          />
        </Stack>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' } }}>
          <Button component="label" variant="outlined" sx={{ alignSelf: 'flex-start' }}>
            {imageFile ? 'Choose a different cover' : 'Add a cover image'}
            <input
              hidden
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={chooseImage}
            />
          </Button>
          <Typography variant="body2" color="text.secondary">
            Optional · JPG, PNG, or WebP · up to 2 MB. Without one, a themed cover is used.
          </Typography>
        </Stack>
        {imagePreview && (
          <Box
            component="img"
            src={imagePreview}
            alt="Preview of the selected event cover"
            sx={{ width: '100%', maxWidth: 560, height: 190, objectFit: 'cover', borderRadius: 2 }}
          />
        )}
        {error && <Alert severity="error">{error}</Alert>}
        <Button type="submit" variant="contained" disabled={busy} sx={{ alignSelf: 'flex-start' }}>
          {busy ? 'Saving…' : 'Create draft'}
        </Button>
      </Stack>
    </Paper>
  );
}

function TierForm({ eventId, onAdded }) {
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [capacity, setCapacity] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    const priceCents = parseMoneyToCents(price);
    if (priceCents === null) return setError('Price must be a number like 2500 or 2500.50');
    setBusy(true);
    setError('');
    try {
      await addTier(eventId, { name, priceCents, capacity: Number(capacity) });
      setName('');
      setPrice('');
      setCapacity('');
      onAdded();
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  return (
    <Stack component="form" onSubmit={handleSubmit} spacing={1.5}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        <TextField size="small" label="Tier name" value={name} onChange={(e) => setName(e.target.value)} required />
        <TextField size="small" label="Price (₦)" value={price} onChange={(e) => setPrice(e.target.value)} required />
        <TextField
          size="small"
          label="Seats"
          type="number"
          value={capacity}
          onChange={(e) => setCapacity(e.target.value)}
          required
        />
        <Button type="submit" variant="outlined" disabled={busy}>
          Add tier
        </Button>
      </Stack>
      {error && <Alert severity="error">{error}</Alert>}
    </Stack>
  );
}

function EventRow({ event, onChanged }) {
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const published = event.status === 'published';

  async function toggle() {
    setError('');
    setBusy(true);
    try {
      await (published ? unpublishEvent(event.id) : publishEvent(event.id));
      onChanged();
      setConfirm(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function uploadCover(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    if (!ACCEPTED_IMAGE_TYPES.includes(file.type) || file.size > MAX_EVENT_IMAGE_BYTES) {
      setError('Choose a JPG, PNG, or WebP image no larger than 2 MB.');
      return;
    }

    setError('');
    setImageBusy(true);
    try {
      await uploadEventImage(event.id, {
        contentType: file.type,
        base64: await readImageAsBase64(file),
      });
      await onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setImageBusy(false);
    }
  }

  return (
    <Paper component="li" variant="outlined" sx={{ p: 2 }}>
      <Stack spacing={1.5}>
        <EventCover event={event} height={150} sx={{ borderRadius: 2 }} />
        <Stack direction="row" spacing={2} sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <Typography variant="h6" component="h3">
              {event.title}
            </Typography>
            <Typography color="text.secondary">
              {event.venue}, {event.city} · {formatDate(event.startsAt)}
            </Typography>
          </div>
          <Chip label={event.status} color={published ? 'success' : 'default'} size="small" />
        </Stack>

        {event.tiers.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            No tiers yet. Add one before you can publish.
          </Typography>
        ) : (
          <Stack component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
            {event.tiers.map((t) => (
              <Typography key={t.id} component="li" variant="body2">
                {t.name} · {formatMoney(t.priceCents)} · {t.sold}/{t.capacity} sold
              </Typography>
            ))}
          </Stack>
        )}

        <TierForm eventId={event.id} onAdded={onChanged} />
        {error && <Alert severity="error">{error}</Alert>}
        <Button component="label" variant="outlined" disabled={imageBusy} sx={{ alignSelf: 'flex-start' }}>
          {imageBusy ? 'Uploading cover…' : 'Upload or replace cover'}
          <input hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadCover} />
        </Button>
        <Button onClick={() => setConfirm(true)} variant={published ? 'outlined' : 'contained'} sx={{ alignSelf: 'flex-start' }}>
          {published ? 'Unpublish' : 'Publish'}
        </Button>
        <Dialog open={confirm} onClose={() => !busy && setConfirm(false)}>
          <DialogTitle>{published ? 'Unpublish event?' : 'Publish event?'}</DialogTitle>
          <DialogContent>
            <Typography>{published ? 'It will disappear from public event search.' : 'It will become visible to attendees.'}</Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setConfirm(false)} disabled={busy}>Cancel</Button>
            <Button onClick={toggle} variant="contained" disabled={busy}>
              {busy ? 'Saving…' : published ? 'Unpublish' : 'Publish'}
            </Button>
          </DialogActions>
        </Dialog>
      </Stack>
    </Paper>
  );
}

export default function Organizer() {
  const [events, setEvents] = useState([]);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');

  const refresh = useCallback(() => {
    return listMyEvents()
      .then((data) => {
        setEvents(data.events);
        setStatus('ready');
      })
      .catch((err) => {
        setError(err.message);
        setStatus('error');
      });
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return (
    <Stack spacing={3}>
      <Typography variant="h4" component="h1">
        My events
      </Typography>

      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' } }}>
        {[
          ['Events', events.length],
          ['Published', events.filter((event) => event.status === 'published').length],
          ['Tickets sold', events.reduce((sum, event) => sum + event.tiers.reduce((tierSum, tier) => tierSum + tier.sold, 0), 0)],
        ].map(([label, value]) => (
          <Paper key={label} variant="outlined" sx={{ p: 2 }}>
            <Typography variant="body2" color="text.secondary">{label}</Typography>
            <Typography variant="h5" fontWeight={800}>{value}</Typography>
          </Paper>
        ))}
      </Box>

      <NewEventForm onCreated={refresh} />

      {status === 'loading' && <Typography role="status">Loading your events…</Typography>}
      {status === 'error' && <Alert severity="error">Could not load your events. {error}</Alert>}
      {status === 'ready' && events.length === 0 && (
        <Typography role="status">You have no events yet. Create your first one above.</Typography>
      )}
      {status === 'ready' && events.length > 0 && (
        <Stack component="ul" spacing={2} sx={{ listStyle: 'none', p: 0, m: 0 }}>
          {events.map((event) => (
            <EventRow key={event.id} event={event} onChanged={refresh} />
          ))}
        </Stack>
      )}
    </Stack>
  );
}

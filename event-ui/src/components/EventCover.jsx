import { Box } from '@mui/material';

const ARTWORK = [
  { key: 'music', terms: /\b(music|afrobeats?|concert|dj|jazz|festival|karaoke|dance)\b/i },
  { key: 'technology', terms: /\b(tech|technology|developer|code|data|ai|startup|software|digital)\b/i },
  { key: 'design', terms: /\b(design|art|creative|fashion|photo|film|culture|exhibition)\b/i },
  { key: 'books', terms: /\b(book|reading|author|literature|poetry|story|writing|library)\b/i },
  { key: 'food', terms: /\b(food|culinary|cook|taste|restaurant|drink|coffee|wine)\b/i },
  { key: 'sports', terms: /\b(sport|football|soccer|run|marathon|fitness|yoga|tennis|game)\b/i },
];

export function getEventArtwork(event) {
  if (typeof event?.imageUrl === 'string' && event.imageUrl.startsWith('/')) return event.imageUrl;
  const text = `${event?.title ?? ''} ${event?.venue ?? ''}`;
  const category = ARTWORK.find((item) => item.terms.test(text))?.key ?? 'gathering';
  return `/images/events/${category}.svg`;
}

export default function EventCover({ event, height = 180, sx }) {
  return (
    <Box
      component="img"
      src={getEventArtwork(event)}
      alt={`${event?.title ?? 'Event'} event cover`}
      loading="lazy"
      sx={{
        display: 'block',
        width: '100%',
        height,
        objectFit: 'cover',
        bgcolor: 'primary.light',
        ...sx,
      }}
    />
  );
}

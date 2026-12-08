import { useCallback, useEffect, useState } from 'react';
import { listMyBookings } from '../api/api.js';

// loading -> ready | empty | error, same pattern as useEvents.
// reload() asks again, for after the person cancels or accepts an offer.
export function useMyBookings() {
  const [state, setState] = useState({ bookings: [], status: 'loading', error: '' });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    listMyBookings()
      .then(({ bookings }) => {
        if (!cancelled) setState({ bookings, status: bookings.length ? 'ready' : 'empty', error: '' });
      })
      .catch((err) => {
        if (!cancelled) setState({ bookings: [], status: 'error', error: err.message });
      });
    return () => {
      cancelled = true;
    };
  }, [version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { ...state, reload };
}

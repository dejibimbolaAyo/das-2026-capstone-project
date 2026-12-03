import { useCallback, useEffect, useState } from 'react';
import { listMyWaitlist } from '../api/api.js';

// The person's own waitlist entries: waiting (with a place in line) or offered
// (with a deadline). A quiet failure is fine here: the page still works without it.
export function useMyWaitlist() {
  const [entries, setEntries] = useState([]);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    listMyWaitlist()
      .then((data) => {
        if (!cancelled) setEntries(data.entries);
      })
      .catch(() => {
        if (!cancelled) setEntries([]);
      });
    return () => {
      cancelled = true;
    };
  }, [version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { entries, reload };
}

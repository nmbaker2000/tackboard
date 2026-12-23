import { useEffect, useState } from 'react';

/** Current time, re-rendering every `intervalMs` (aligned to the next tick so the clock flips on time). */
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let id: ReturnType<typeof setInterval>;
    const first = setTimeout(() => {
      setNow(new Date());
      id = setInterval(() => setNow(new Date()), intervalMs);
    }, intervalMs - (Date.now() % intervalMs));
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [intervalMs]);
  return now;
}

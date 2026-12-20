import { useEffect, useState } from 'react';

/** Whole minutes left until `iso`, rounded up, never below 0; re-read every 15 s while `active`. */
export function useMinutesLeft(iso: string, active: boolean): number {
  const left = () => Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 60_000));
  const [minutes, setMinutes] = useState(left);
  useEffect(() => {
    setMinutes(left());
    if (!active) return;
    const t = setInterval(() => setMinutes(left()), 15_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [iso, active]);
  return minutes;
}

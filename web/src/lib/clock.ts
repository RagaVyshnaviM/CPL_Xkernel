import { State } from '@cpl/shared';
import { useEffect, useState } from 'react';
import { apiGet } from './api.ts';
import { timeLeft } from './countdown.ts';
import { latestOnly } from './latest.ts';
import { useLive } from './socket.ts';

/** The current round and the caller's time left, ticking. */
export function useClock() {
  const [seen, setSeen] = useState<{ round: NonNullable<State['round']>; at: number }>();
  const [now, setNow] = useState(() => performance.now());

  const [load] = useState(() =>
      latestOnly(
        async () => State.parse(await apiGet('/state')),
        ({ round }) => {
          const at = performance.now();
          if (round) setSeen({ round, at });
          setNow(at);
        },
      ),
  );
  useLive('round', load);

  useEffect(() => {
    const tick = setInterval(() => setNow(performance.now()), 250);
    // A laptop that slept, or a hidden tab, may be behind.
    document.addEventListener('visibilitychange', load);
    return () => {
      clearInterval(tick);
      document.removeEventListener('visibilitychange', load);
    };
  }, [load]);

  return seen && { ...seen.round, timeLeftMs: timeLeft(seen.round, Math.max(0, now - seen.at)) };
}

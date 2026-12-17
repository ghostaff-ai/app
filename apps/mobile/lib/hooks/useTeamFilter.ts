import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { parseTeamFilter, type TeamFilter } from '@/lib/team/filters';

// What a person last filtered Equipo by (agents-under-agents.md, decision 8), kept on the phone (the browser's
// storage on the web) per person and organisation, so Equipo opens as they left it. `stored` is null until they
// choose, or where it can't be read: Equipo then picks the default (teamFilterFor). `loaded` says the read is done,
// so Equipo never shows one filter and then another; what belongs to another person or organisation is never
// returned, not even for one render after a switch.

const PREFIX = 'ghostaff.teamFilter.';

export const teamFilterKey = (me: string, orgId: string) => `${PREFIX}${me}:${orgId}`;

type Held = { key: string | null; filter: TeamFilter | null; loaded: boolean };

export function useTeamFilter(me: string | undefined, orgId: string | undefined) {
  const key = me && orgId ? teamFilterKey(me, orgId) : null;
  const [held, setHeld] = useState<Held>({ key: null, filter: null, loaded: false });
  // The keys the person chose a filter for in this visit: a read that comes back later doesn't undo their tap.
  const chosen = useRef(new Set<string>());

  useEffect(() => {
    if (!key) return;
    let live = true;
    AsyncStorage.getItem(key)
      .then(
        (raw) => parseTeamFilter(raw),
        (e: unknown) => {
          // Not remembered: the default, as for someone who never chose.
          console.warn('[teamFilter] not read', e);
          return null;
        },
      )
      .then((filter) => {
        if (!live || chosen.current.has(key)) return;
        setHeld({ key, filter, loaded: true });
      });
    return () => {
      live = false;
    };
  }, [key]);

  const choose = useCallback(
    (next: TeamFilter) => {
      if (!key) return;
      chosen.current.add(key);
      setHeld({ key, filter: next, loaded: true });
      AsyncStorage.setItem(key, JSON.stringify(next)).catch((e: unknown) => console.warn('[teamFilter] not remembered', e));
    },
    [key],
  );

  const mine = held.key === key;
  return { stored: mine ? held.filter : null, loaded: !key || (mine && held.loaded), choose };
}

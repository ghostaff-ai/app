import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';
import { parseTeamFilter, type TeamFilter } from '@/lib/team/filters';

// What a person last filtered Equipo by (agents-under-agents.md, decision 8), kept on the phone (the browser's
// storage on the web) per person and organisation, so Equipo opens as they left it. Null until they choose, or where
// it can't be read: Equipo then picks the default (teamFilterFor).

const PREFIX = 'ghostaff.teamFilter.';

export function useTeamFilter(me: string | undefined, orgId: string | undefined) {
  const key = me && orgId ? `${PREFIX}${me}:${orgId}` : null;
  const [filter, setFilter] = useState<TeamFilter | null>(null);

  useEffect(() => {
    if (!key || !me) return;
    let live = true;
    setFilter(null);
    AsyncStorage.getItem(key)
      .then((raw) => {
        if (live) setFilter(parseTeamFilter(raw));
      })
      .catch(() => {
        // Not remembered: their own agents, as for someone who never chose.
      });
    return () => {
      live = false;
    };
  }, [key, me]);

  const choose = useCallback(
    (next: TeamFilter) => {
      setFilter(next);
      if (key) AsyncStorage.setItem(key, JSON.stringify(next)).catch(() => {});
    },
    [key],
  );

  return { stored: filter, choose };
}

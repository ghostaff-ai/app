import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { type BoardPrefs, type BoardView, boardPrefsKey, parseBoardPrefs } from '@/lib/planBoard';

// How a person left the Plan board (plan-tab-v2.md, «Views and folded blocks are the person's»): «Por estado» or
// «Por hito», and which blocks of «Por hito» are folded. Kept on the phone (the browser's storage on the web) per
// person and organisation, as Equipo keeps its filter (useTeamFilter.ts), never in the record. Until it is read,
// or where it can't be, the board is «Por estado» with nothing folded; what belongs to another person or
// organisation is never returned, not even for one render after a switch.

const DEFAULT: BoardPrefs = { view: 'state', folded: [] };

type Held = { key: string | null; prefs: BoardPrefs };

export function usePlanBoardPrefs(me: string | null, orgId: string | null) {
  const key = me && orgId ? boardPrefsKey(me, orgId) : null;
  const [held, setHeld] = useState<Held>({ key: null, prefs: DEFAULT });
  // A choice made before the read came back is not undone by it.
  const chosen = useRef(new Set<string>());

  useEffect(() => {
    if (!key) return;
    let live = true;
    AsyncStorage.getItem(key)
      .then(
        (raw) => parseBoardPrefs(raw),
        (e: unknown) => {
          console.warn('[planBoard] not read', e);
          return null;
        },
      )
      .then((prefs) => {
        if (!live || chosen.current.has(key)) return;
        setHeld({ key, prefs: prefs ?? DEFAULT });
      });
    return () => {
      live = false;
    };
  }, [key]);

  const prefs = held.key === key ? held.prefs : DEFAULT;
  const latest = useRef(prefs);
  latest.current = prefs;

  const change = useCallback(
    (next: (p: BoardPrefs) => BoardPrefs) => {
      if (!key) return;
      chosen.current.add(key);
      const prefs = next(latest.current);
      latest.current = prefs;
      setHeld({ key, prefs });
      AsyncStorage.setItem(key, JSON.stringify(prefs)).catch((e: unknown) => console.warn('[planBoard] not remembered', e));
    },
    [key],
  );

  const setView = useCallback((view: BoardView) => change((p) => ({ ...p, view })), [change]);
  const toggleFold = useCallback(
    (lane: string) => change((p) => ({ ...p, folded: p.folded.includes(lane) ? p.folded.filter((k) => k !== lane) : [...p.folded, lane] })),
    [change],
  );

  return { view: prefs.view, folded: prefs.folded, setView, toggleFold };
}

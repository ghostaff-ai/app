import type { PushSettings, PushSwitch } from '@ghostaff/shared';
import { describeError } from '@ghostaff/shared';
import { getPushSettings, setAgentFollow, setAvisoSwitch, setDailyPushHour, setProgramBell, setPushPaused, setPushSwitch } from '@ghostaff/shared/services';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { supabase } from '../supabase';

/**
 * The signed-in person's push switches (decision-notifications.md, «Settings»), read again whenever the
 * screen comes back, so a change Secretaría made on an approved card shows. A switch moves at once and
 * goes back, with the error, if the database refuses it; each change says whether it was kept.
 */
export function usePushSettings() {
  const [settings, setSettings] = useState<PushSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Only the newest read or change may set what the screen shows.
  const latest = useRef(0);

  const load = useCallback(async () => {
    const mine = ++latest.current;
    try {
      const s = await getPushSettings(supabase);
      if (mine !== latest.current) return;
      setSettings(s);
      setError(null);
    } catch (e) {
      if (mine === latest.current) setError(describeError(e).text);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const change = useCallback(
    async (next: (s: PushSettings) => PushSettings, write: () => Promise<void>): Promise<boolean> => {
      setSettings((s) => (s ? next(s) : s));
      setError(null);
      // A read already on its way would bring back what was there before this change.
      latest.current++;
      try {
        await write();
        return true;
      } catch (e) {
        // Whichever change failed, the screen goes back to what the database holds, and says why.
        setError(describeError(e).text);
        void load();
        return false;
      }
    },
    [load],
  );

  const setSwitch = useCallback(
    (sw: PushSwitch) =>
      change(
        (s) => ({
          ...s,
          mutes: [
            ...s.mutes.filter((m) => !(m.orgId === sw.orgId && m.agentId === sw.agentId && m.kind === sw.kind)),
            ...(sw.on ? [] : [{ orgId: sw.orgId, agentId: sw.agentId, kind: sw.kind }]),
          ],
        }),
        () => setPushSwitch(supabase, sw),
      ),
    [change],
  );
  const setFollow = useCallback(
    (agent: { id: string; orgId: string }, on: boolean) =>
      change(
        (s) => ({ ...s, follows: [...s.follows.filter((f) => f.agentId !== agent.id), { orgId: agent.orgId, agentId: agent.id, on }] }),
        () => setAgentFollow(supabase, agent.id, on),
      ),
    [change],
  );
  const setAviso = useCallback(
    (avisoId: string, on: boolean) =>
      change(
        (s) => ({ ...s, avisoMutes: [...s.avisoMutes.filter((id) => id !== avisoId), ...(on ? [] : [avisoId])] }),
        () => setAvisoSwitch(supabase, avisoId, on),
      ),
    [change],
  );
  const setBell = useCallback(
    (programId: string, on: boolean) =>
      change(
        (s) => ({ ...s, programBells: [...s.programBells.filter((id) => id !== programId), ...(on ? [programId] : [])] }),
        () => setProgramBell(supabase, programId, on),
      ),
    [change],
  );
  const setPaused = useCallback((paused: boolean) => change((s) => ({ ...s, paused }), () => setPushPaused(supabase, paused)), [change]);
  const setHour = useCallback((hour: number) => change((s) => ({ ...s, dailyHour: hour }), () => setDailyPushHour(supabase, hour)), [change]);

  return { settings, error, setSwitch, setFollow, setAviso, setBell, setPaused, setHour, reload: load };
}

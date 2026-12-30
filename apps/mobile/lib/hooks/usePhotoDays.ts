import type { AgentPhotoDay } from '@ghostaff/shared';
import { getAgentPhotoDay, listAgentPhotoDays } from '@ghostaff/shared/services';
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';

// An agent's panels by day (agent-photo.md, «Days»): the days there are, and the one shown, the newest until a person
// picks another. A day read is kept, so going back to it draws at once while it is read again. `reload` is for when the
// agent may have written one: what was shown stays until it is read.

export function usePhotoDays(agentId: string) {
  const [days, setDays] = useState<string[]>([]);
  const [read, setRead] = useState<Record<string, AgentPhotoDay | null>>({});
  const [picked, setPicked] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  // An answer for an agent you already left is dropped.
  const current = useRef(agentId);
  current.current = agentId;
  const day = picked ?? days[0] ?? null;

  useEffect(() => {
    setDays([]);
    setRead({});
    setPicked(null);
  }, [agentId]);

  const load = useCallback(async () => {
    if (!day) return;
    setFailed(false);
    try {
      const panel = await getAgentPhotoDay(supabase, agentId, day);
      if (current.current === agentId) setRead((all) => ({ ...all, [day]: panel }));
    } catch {
      if (current.current === agentId) setFailed(true);
    }
  }, [agentId, day]);
  useEffect(() => void load(), [load]);

  const loadNow = useRef(load);
  loadNow.current = load;
  const reload = useCallback(async () => {
    try {
      const all = await listAgentPhotoDays(supabase, agentId);
      if (current.current !== agentId) return;
      setDays(all);
      await loadNow.current();
    } catch {
      // An extra on top of the page: it shows without it.
    }
  }, [agentId]);

  return { days, day, panel: day ? read[day] : undefined, failed, retry: load, pick: setPicked, reload };
}

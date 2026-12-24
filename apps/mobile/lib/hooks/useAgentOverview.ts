import type { AgentPhoto, AgentRun } from '@ghostaff/shared';
import { getAgentPhoto, listAgentRuns, listWorkingAgents } from '@ghostaff/shared/services';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useInbox } from '@/lib/hooks/useDecisions';
import { supabase } from '@/lib/supabase';

// The top of an agent's page (team-board.md, decision 4): what it is doing,
// its decisions waiting for you, its photo (agent-photo.md), and what its runs of the last week say they did.

/** How far back «Últimamente» looks. */
const RECENT_DAYS = 7;

/** What was shown, when what was just read says the same: a read that changed nothing draws nothing. */
const unlessSame = <T>(read: T) => (shown: T): T => (JSON.stringify(shown) === JSON.stringify(read) ? shown : read);

export type AgentOverview = ReturnType<typeof useAgentOverview>;

export function useAgentOverview(orgId: string | null, agentId: string | undefined) {
  const inbox = useInbox(orgId);
  const [runs, setRuns] = useState<AgentRun[]>([]);
  const [working, setWorking] = useState(false);
  const [photo, setPhoto] = useState<AgentPhoto | null>(null);
  const { reload: reloadInbox } = inbox;
  // The agent being shown: an answer for one you already left is dropped.
  const current = useRef(agentId);
  current.current = agentId;

  const reload = useCallback(async () => {
    if (!orgId || !agentId) return;
    void reloadInbox();
    const since = new Date(Date.now() - RECENT_DAYS * 86_400_000);
    // Both are extras on top of the page: on an error it shows without them.
    const [recent, busy, kept] = await Promise.all([
      listAgentRuns(supabase, agentId, since).catch(() => [] as AgentRun[]),
      listWorkingAgents(supabase, orgId).catch(() => new Set<string>()),
      getAgentPhoto(supabase, agentId).catch(() => null),
    ]);
    if (current.current !== agentId) return;
    setRuns(unlessSame(recent));
    setWorking(busy.has(agentId));
    setPhoto(unlessSame(kept));
  }, [orgId, agentId, reloadInbox]);

  const { decisions } = inbox;
  const waiting = useMemo(() => decisions.filter((d) => !d.answer && d.agent?.id === agentId), [decisions, agentId]);
  return useMemo(() => ({ waiting, runs, working, photo, reload }), [waiting, runs, working, photo, reload]);
}

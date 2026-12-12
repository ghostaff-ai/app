import type { AgentPhoto, AgentRun } from '@ghostaff/shared';
import { listAgentPhotos, listLatestRuns } from '@ghostaff/shared/services';
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';

// What Equipo's cards show besides the team itself (empresa-equipo-decision.md, decision 4): each
// agent's photo and its last run. One query of each for the whole organisation. They are extras: on
// an error the cards still show, without them, and `failed` says so.

/** How far back a card's news from runs looks, the same week the agent's page calls «Últimamente». */
const RECENT_DAYS = 7;

export type TeamCardsData = {
  photos: ReadonlyMap<string, AgentPhoto>;
  runs: ReadonlyMap<string, AgentRun>;
  failed: boolean;
  /** Read at least once for this organisation: before it, a card without news says nothing. */
  loaded: boolean;
};

const EMPTY: TeamCardsData = { photos: new Map(), runs: new Map(), failed: false, loaded: false };

export function useTeamCards(orgId: string | null) {
  const [data, setData] = useState<TeamCardsData>(EMPTY);
  // Only the newest request's answer is kept: an older one, or one for an organisation the person has since left, is dropped.
  const latest = useRef(0);

  // Another organisation starts empty, never with the last one's figures.
  useEffect(() => {
    latest.current += 1;
    setData(EMPTY);
  }, [orgId]);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    if (!orgId) return setData(EMPTY);
    const since = new Date(Date.now() - RECENT_DAYS * 86_400_000);
    const [photos, runs] = await Promise.allSettled([listAgentPhotos(supabase, orgId), listLatestRuns(supabase, orgId, since)]);
    if (request !== latest.current) return;
    setData({
      photos: new Map(photos.status === 'fulfilled' ? photos.value.map((p) => [p.agentId, p]) : []),
      runs: new Map(runs.status === 'fulfilled' ? runs.value.map((r) => [r.agentId, r]) : []),
      failed: photos.status === 'rejected' || runs.status === 'rejected',
      loaded: true,
    });
  }, [orgId]);

  return { ...data, reload };
}

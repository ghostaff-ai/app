import { type Agent, describeError } from '@ghostaff/shared';
import { getAgent, listAgents } from '@ghostaff/shared/services';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchShared, peekCache, readsSettled, useCached, writeCache } from '../cache';
import { supabase } from '../supabase';

/** An organisation's agents, read from the database as the signed-in person: shown at once from what was read last (cache.ts). */
export function useAgents(orgId: string | null) {
  const fetch = useCallback(() => listAgents(supabase, orgId!), [orgId]);
  const { data, ...rest } = useCached<Agent[]>(orgId ? `agents:${orgId}` : null, orgId ? fetch : null, []);
  return { items: data, ...rest };
}

/**
 * Reads the organisation's agents again for every screen showing them, after a change made elsewhere (a screen
 * pushed on top of the agent's page): a read begun before the change is waited out first, so it can't land after.
 */
export async function refreshAgents(orgId: string): Promise<void> {
  const key = `agents:${orgId}`;
  await readsSettled(key);
  await fetchShared(key, () => listAgents(supabase, orgId));
}

/** A change the person made that the list read doesn't have yet. */
interface Edit {
  n: number;
  agentId: string;
  change: Partial<Agent>;
}

const withEdits = (agent: Agent, edits: readonly Edit[]): Agent =>
  edits.reduce((a, e) => (e.agentId === a.id ? { ...a, ...e.change } : a), agent);

/**
 * One agent and its team, from the kept list of the organisation on screen (`orgId`), so its sheet opens at once.
 * Only when that list has answered without it (it is another organisation's, or gone) is it read on its own.
 * `agent` is undefined until known and null when there is none; `team` is null until known, or when it can't be read.
 */
export function useAgent(id: string | undefined, orgId: string | null) {
  const own = useAgents(orgId);
  const listed = own.ready ? own.items.find((a) => a.id === id) : undefined;
  const missing = !!id && !listed && (!orgId || (own.ready && !own.loading));
  const [alone, setAlone] = useState<{ id: string; agent: Agent | null; error: string | null } | null>(null);
  useEffect(() => {
    if (!id || !missing) return;
    let alive = true;
    getAgent(supabase, id)
      .then((agent) => alive && setAlone({ id, agent, error: null }))
      .catch((e) => alive && setAlone((was) => ({ id, agent: was?.id === id ? was.agent : null, error: describeError(e).text })));
    return () => {
      alive = false;
    };
  }, [id, missing]);

  const read = !listed && alone?.id === id ? alone : null;
  const elsewhere = read?.agent && read.agent.orgId !== orgId ? read.agent.orgId : null;
  const theirs = useAgents(elsewhere);
  const list = elsewhere ? theirs : own;
  const found = listed ?? (theirs.ready ? theirs.items.find((a) => a.id === id) : undefined) ?? read?.agent;

  const [edits, setEdits] = useState<Edit[]>([]);
  const count = useRef(0);
  const known = list.ready && (list.items.length > 0 || !list.error) ? list.items : null;
  const agent = useMemo(() => found && withEdits(found, edits), [found, edits]);
  const team = useMemo(() => known && known.map((a) => withEdits(a, edits)), [known, edits]);

  /**
   * Shows `change` on one of the team at once and saves it. It stays on top until the team has been read again after
   * the save, so a read begun before it can't bring the old value back. Refused, it goes, and the refusal is thrown.
   */
  const home = agent?.orgId ?? orgId;
  const change = useCallback(
    async (agentId: string, to: Partial<Agent>, save: () => Promise<unknown>) => {
      const edit: Edit = { n: ++count.current, agentId, change: to };
      const drop = () => setEdits((all) => all.filter((e) => e.n !== edit.n));
      setEdits((all) => [...all, edit]);
      try {
        await save();
      } catch (e) {
        drop();
        throw e;
      }
      if (home)
        void refreshAgents(home).then(drop, (e) => {
          // Saved, though the team couldn't be read again: what is kept takes the change as it was saved. With nothing
          // kept to take it (the agent was read on its own), it stays on top.
          console.warn('[agents] could not read the team again', e);
          const kept = peekCache<Agent[]>(`agents:${home}`);
          if (!kept) return;
          writeCache(`agents:${home}`, kept.map((a) => withEdits(a, [edit])));
          drop();
        });
    },
    [home],
  );

  /** Reads the team again, as when the screen comes back: not joining a read begun before what changed meanwhile. */
  const listReload = list.reload;
  const reload = useCallback(async () => {
    if (home) await readsSettled(`agents:${home}`);
    await listReload();
  }, [home, listReload]);

  return { agent, team, error: read?.error ?? list.error, change, reload };
}

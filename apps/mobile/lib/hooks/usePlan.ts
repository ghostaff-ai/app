import type { Plan } from '@ghostaff/shared';
import { type EngineAccess, listPlan, listWorkingAgents } from '@ghostaff/shared/services';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { fetchShared, readsSettled, useCached } from '../cache';
import { type AgentsNow, ownerChoices, planErrorText, planUnreachable } from '../plan';
import { supabase } from '../supabase';
import { waitingByAgent } from '../team/status';
import { useAgents } from './useAgents';
import { useMembers, useMyLevels } from './useChat';
import { useEngine } from './useConnections';
import { useInbox } from './useDecisions';

// The organisation's plan for the Plan tab and its screens (roadmap.md, PR 2). Every screen reads the same
// kept copy (cache.ts, `plan:<org>`), so a write on a sheet shows on the board underneath at once. Writes go
// through the engine, which commits them to the record and projects them; its 2xx doesn't promise the row is
// already there, so every write reads the plan again after it, and so does every refusal: most say the plan
// moved under the screen (a proposal taken elsewhere, a task gone), and a timeout may still have been made.

const EMPTY: Plan = { milestones: [], tasks: [] };
const keyOf = (orgId: string) => `plan:${orgId}`;

/** The plan, shown at once from what was read last and read again on every mount and `reload`. */
export function usePlan(orgId: string | null) {
  const fetch = useCallback(() => listPlan(supabase, orgId!), [orgId]);
  const { data, ...rest } = useCached<Plan>(orgId ? keyOf(orgId) : null, orgId ? fetch : null, EMPTY);
  return { plan: data, ...rest };
}

/** Reads the plan again and hands it to every screen showing it, after any read from before the write. */
async function readAgain(orgId: string): Promise<void> {
  await readsSettled(keyOf(orgId));
  await fetchShared(keyOf(orgId), () => listPlan(supabase, orgId));
}

/**
 * A change to the plan through the engine: `busy` while it goes, the plan read again after it, and what went
 * wrong in words (`error`), or `unreachable` when the organisation's record can't be written from here.
 * `run` answers whether the change was made.
 */
export function usePlanWrite(orgId: string | null) {
  const engine = useEngine();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unreachable, setUnreachable] = useState(false);
  const current = useRef(orgId);
  current.current = orgId;

  // Another space: what was going on, or couldn't be done, was the other one's.
  useEffect(() => {
    setBusy(false);
    setError(null);
    setUnreachable(false);
  }, [orgId]);

  const run = useCallback(
    async (work: (engine: EngineAccess, orgId: string) => Promise<unknown>): Promise<boolean> => {
      if (!engine || !orgId) return false;
      setBusy(true);
      setError(null);
      try {
        await work(engine, orgId);
      } catch (e) {
        if (current.current === orgId) {
          if (planUnreachable(e)) setUnreachable(true);
          else setError(planErrorText(e));
          setBusy(false);
        }
        await readAgain(orgId).catch(() => undefined);
        return false;
      }
      // Made: what is shown catches up. A read that fails here leaves the board to its own next read, which
      // says so on the board (usePlan), rather than calling a change that was made a failure.
      await readAgain(orgId).catch(() => undefined);
      if (current.current === orgId) setBusy(false);
      return true;
    },
    [engine, orgId],
  );

  return { run, busy, error, setError, unreachable };
}

/** How often the board asks again who is at work while it is on screen (as Equipo does, useTeam.ts). */
const WORKING_EVERY_MS = 20_000;

/**
 * Who is at work and which agents have a decision open for you: «Trabajando» and «Te espera» on the tasks, and
 * the decisions themselves for the task's page.
 */
export function useAgentsNow(orgId: string | null): AgentsNow & { decisions: ReturnType<typeof useInbox>['decisions'] } {
  const inbox = useInbox(orgId);
  const [working, setWorking] = useState<ReadonlySet<string>>(new Set());
  const [focused, setFocused] = useState(true);
  const { reload: reloadInbox } = inbox;
  const current = useRef(orgId);
  current.current = orgId;

  const readWorking = useCallback(async () => {
    if (!orgId) return;
    // A nicety on top of the board, as on Equipo: on an error, nobody shows as working.
    const now = await listWorkingAgents(supabase, orgId).catch(() => new Set<string>());
    if (current.current === orgId) setWorking(now);
  }, [orgId]);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      void readWorking();
      void reloadInbox();
      return () => setFocused(false);
    }, [readWorking, reloadInbox]),
  );

  useEffect(() => {
    if (!focused) return;
    const t = setInterval(() => void readWorking(), WORKING_EVERY_MS);
    return () => clearInterval(t);
  }, [focused, readWorking]);

  const waiting = useMemo(() => waitingByAgent(inbox.decisions), [inbox.decisions]);
  return useMemo(() => ({ working, waiting, decisions: inbox.decisions }), [working, waiting, inbox.decisions]);
}

/** Who a task can be given to (people, and the agents the person may talk to), with the lists the faces come from. */
export function usePlanPeople(orgId: string | null) {
  const { session } = useAuth();
  const me = session?.user.id ?? null;
  const agents = useAgents(orgId);
  const { members, ready: membersReady } = useMembers(orgId);
  const { levels, ready: levelsReady } = useMyLevels(orgId);
  const choices = useMemo(() => ownerChoices(me, members, agents.items, levels), [me, members, agents.items, levels]);
  return { me, choices, agents: agents.items, members, levels, ready: agents.ready && membersReady && levelsReady };
}

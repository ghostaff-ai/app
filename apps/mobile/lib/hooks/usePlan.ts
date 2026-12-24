import type { CodeEvidence, Plan, PlanMilestone, PlanTask, PlanTaskSource } from '@ghostaff/shared';
import { type EngineAccess, listPlan, listTaskEvidence, listWorkingAgents, updatePlanTask } from '@ghostaff/shared/services';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { fetchShared, onForget, readsSettled, useCached, watchCache } from '../cache';
import { type AgentsNow, ownerChoices, ownerInput, planErrorText, planUnreachable, UNREACHABLE } from '../plan';
import { applyMove, type MovePatch, type MoveTarget, movePatch, moveText, type TaskChange, undoPatch } from '../planBoard';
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

const NO_EVIDENCE: CodeEvidence = { commits: [], pulls: [], branch: null, doneEnv: 'beta' };

/** The code linked to the plan a task mirrors, shown at once from what was read last and read again on every mount. */
export function useTaskEvidence(orgId: string | null, { repo, plan }: PlanTaskSource) {
  const fetch = useCallback(() => listTaskEvidence(supabase, orgId!, repo, plan), [orgId, repo, plan]);
  const { data, error } = useCached<CodeEvidence>(orgId ? `evidence:${orgId}:${repo}:${plan}` : null, orgId ? fetch : null, NO_EVIDENCE);
  return { evidence: data, error };
}

/**
 * Reads the plan again and hands it to every screen showing it, after any read from before the write. `onStart`
 * runs once those are over: whatever plan comes after it was read after the write.
 */
async function readAgain(orgId: string, onStart?: () => void): Promise<void> {
  await readsSettled(keyOf(orgId));
  onStart?.();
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

/** The last write on its way to each task, whichever screen made it: the next one waits for it. */
const lastWrite = new Map<string, Promise<unknown>>();
/** Goes up when the signed-in person changes. */
let turn = 0;
onForget(() => {
  turn++;
  lastWrite.clear();
});

/**
 * Runs `work` once every write to this task before it is over: two of the same field never land reversed. The
 * engine takes a write as whoever is signed in when it goes, so one still waiting when they leave isn't sent.
 */
function afterLast<T>(key: string, work: () => Promise<T>): Promise<T> {
  const asked = turn;
  const mine = (lastWrite.get(key) ?? Promise.resolve()).then(() => {
    if (turn !== asked) throw new Error('not sent: the person who made this change has signed out');
    return work();
  });
  const over = mine
    .catch(() => undefined)
    .then(() => {
      if (lastWrite.get(key) === over) lastWrite.delete(key);
    });
  lastWrite.set(key, over);
  return mine;
}

/**
 * Changes to one task that show the moment they are tapped (a task's page): `changes` is what is on its way, in
 * order, for the page to draw over the task as read (applyMove). They go one after another, and each is dropped
 * with the first plan read after it was made, or as soon as it is refused, when `onError` gets why. `inOrder`
 * runs another write to the same task after them. What was tapped is still sent when the page is left, unless the
 * person signs out first.
 */
export function useTaskChanges(orgId: string | null, taskId: string, onError: (why: string | null) => void) {
  const engine = useEngine();
  const key = `${orgId ?? ''}/${taskId}`;
  const [sent, setSent] = useState<readonly { id: number; key: string; change: TaskChange; made: boolean }[]>([]);
  const nextId = useRef(0);
  /** The task on screen; null once the page has gone. */
  const current = useRef<string | null>(key);
  useEffect(() => {
    current.current = key;
    return () => {
      current.current = null;
    };
  }, [key]);

  // A change that was made leaves together with the plan that brings it.
  useEffect(() => {
    if (!orgId) return;
    return watchCache<Plan>(keyOf(orgId), () => setSent((all) => (all.some((s) => s.made) ? all.filter((s) => !s.made) : all)));
  }, [orgId]);

  const inOrder = useCallback(<T,>(work: () => Promise<T>) => afterLast(key, work), [key]);

  const make = useCallback(
    async (change: TaskChange) => {
      if (!engine || !orgId) return onError(UNREACHABLE.title);
      const id = ++nextId.current;
      onError(null);
      setSent((all) => [...all, { id, key, change, made: false }]);
      const { owner, ...rest } = change;
      try {
        await afterLast(key, () => updatePlanTask(engine, orgId, taskId, { ...rest, ...(owner === undefined ? {} : { owner: ownerInput(owner) }) }));
      } catch (e) {
        if (current.current !== null) setSent((all) => all.filter((s) => s.id !== id));
        if (current.current === key) onError(planUnreachable(e) ? UNREACHABLE.title : planErrorText(e));
        await readAgain(orgId).catch(() => undefined);
        return;
      }
      // A read that fails here leaves the change on screen until the next one that doesn't.
      await readAgain(orgId, () => {
        if (current.current !== null) setSent((all) => all.map((s) => (s.id === id ? { ...s, made: true } : s)));
      }).catch(() => undefined);
    },
    [engine, orgId, taskId, key, onError],
  );

  const changes = useMemo(() => sent.filter((s) => s.key === key).map((s) => s.change), [sent, key]);
  return { changes, make, inOrder };
}

/** What the bar at the bottom of the board says after a move: what was done and its «Deshacer», or why it wasn't. */
export interface MoveNotice {
  /** A new one each time: its timer starts again. */
  id: number;
  text: string;
  /** Null for a move that failed (nothing to undo). */
  undo: (() => void) | null;
}

/**
 * Moving cards on the board (plan-tab-v2.md, «What it takes»): optimistic, so the card moves at once while the
 * engine writes it. `moves` is what is on its way, by task id, for the board to show over the plan as read
 * (withMoves); each is dropped once the plan has been read again after it, or once it failed, when the card goes
 * back and `notice` says why. «Deshacer» is one more updatePlanTask with what was there before.
 */
export function usePlanMoves(orgId: string | null, milestones: readonly PlanMilestone[], today: string) {
  const engine = useEngine();
  const [moves, setMoves] = useState<Record<string, { seq: number; patch: MovePatch }>>({});
  const [notice, setNotice] = useState<MoveNotice | null>(null);
  const seq = useRef(0);
  const current = useRef(orgId);
  current.current = orgId;

  // Another space: its moves and its bar were the other one's.
  useEffect(() => {
    setMoves({});
    setNotice(null);
  }, [orgId]);

  const send = useCallback(
    async (task: PlanTask, patch: MovePatch, undo: MovePatch | null) => {
      const mine = ++seq.current;
      if (!engine || !orgId) {
        setNotice({ id: mine, text: `No se ha movido. ${UNREACHABLE.title}`, undo: null });
        return;
      }
      setMoves((m) => ({ ...m, [task.id]: { seq: mine, patch: { ...m[task.id]?.patch, ...patch } } }));
      if (undo) {
        const moved = applyMove(task, patch, today);
        setNotice({ id: mine, text: moveText(task, patch, milestones), undo: () => void send(moved, undo, null) });
      } else setNotice(null);
      // Only the latest move of a card takes its overlay away: an earlier one finishing late leaves the later one shown.
      const settle = () => {
        if (current.current !== orgId) return;
        setMoves((m) => {
          if (m[task.id]?.seq !== mine) return m;
          const { [task.id]: _done, ...rest } = m;
          return rest;
        });
      };
      try {
        await updatePlanTask(engine, orgId, task.id, patch);
      } catch (e) {
        settle();
        if (current.current === orgId) {
          const why = planUnreachable(e) ? UNREACHABLE.title : planErrorText(e);
          setNotice({ id: mine, text: `No se ha movido. ${why}`, undo: null });
        }
        await readAgain(orgId).catch(() => undefined);
        return;
      }
      // Made: the card stays where it was dropped until the plan read again has it there.
      await readAgain(orgId).catch(() => undefined);
      settle();
    },
    [engine, orgId, milestones, today],
  );

  const move = useCallback(
    (task: PlanTask, target: MoveTarget) => {
      const patch = movePatch(task, target);
      if (patch) void send(task, patch, undoPatch(task, patch));
    },
    [send],
  );

  const pending = useMemo(() => Object.fromEntries(Object.entries(moves).map(([id, m]) => [id, m.patch])), [moves]);
  const dismiss = useCallback(() => setNotice(null), []);
  return { pending, move, notice, dismiss };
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

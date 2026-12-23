import { describeError, madridMonth } from '@ghostaff/shared';
import type { AiPick, AiUsageDay, Connection } from '@ghostaff/shared';
import { type EngineAccess, getAiPick, listAiUsage, listConnections, readClaudeLimits, setAiPick } from '@ghostaff/shared/services';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCached } from '../cache';
import { connection, watchedFetch } from '../connection';
import { renewed } from '../connections';
import { accessToken, useAuth } from '../auth/AuthContext';
import { engineUrl } from '../env';
import { supabase } from '../supabase';

// Every mounted copy of the hook, so that a connection made or removed on one
// screen reaches the others: the layout's AI gate lifts the moment an account
// is connected on its page.
const mounted = new Set<() => Promise<void>>();

/** Reads the connections again in every screen showing them: for a change made where they aren't listed (a guide's own screen). */
export async function reloadConnections(): Promise<void> {
  await Promise.all([...mounted].map((l) => l()));
}

/**
 * An organisation's connections, read from the database as the signed-in person: shown at once from what was read
 * last (cache.ts). `loaded` is true once something is known for this organisation, kept or read, so the way in
 * (the layout's AI gate) doesn't wait for the network on every launch.
 */
export function useConnections(orgId: string | null) {
  const fetch = useCallback(() => listConnections(supabase, orgId!), [orgId]);
  const { data, loading, error, ready, reload: load } = useCached<Connection[]>(orgId ? `connections:${orgId}` : null, orgId ? fetch : null, []);

  useEffect(() => {
    mounted.add(load);
    return () => {
      mounted.delete(load);
    };
  }, [load]);

  /** Read again, here and in every other screen showing connections. */
  const reload = useCallback(() => reloadConnections(), []);

  return { items: data, loading, loaded: ready, error, reload };
}

const engineFetch = watchedFetch(connection, false);

/** How to call the engine as the signed-in person; null when not signed in. */
export function useEngine(): EngineAccess | null {
  const { session } = useAuth();
  const userId = session?.user.id;
  // The token is asked for on each call (accessToken), so a refresh never leaves a screen holding an expired one.
  return useMemo(() => (userId ? { url: engineUrl, token: accessToken, fetch: engineFetch } : null), [userId]);
}

/** What each of the organisation's AI accounts did in the last 30 days, per agent and day. */
export function useAiUsage(orgId: string | null) {
  const [rows, setRows] = useState<AiUsageDay[]>([]);
  const load = useCallback(async () => {
    if (!orgId) return setRows([]);
    // Usage is a nicety on the cards: if it cannot be read, they go on without it.
    setRows(await listAiUsage(supabase, orgId).catch(() => []));
  }, [orgId]);
  useEffect(() => {
    void load();
  }, [load]);
  return { rows, reload: load };
}

/** A day before any organisation used AI here: reading from it reads all of it. */
const FIRST_DAY = Date.UTC(2026, 0, 1);

/**
 * What each AI account has done since the start, per agent and day, for Empresa's «Gasto en IA», which
 * shows one month or all of it (`month`: this month in Madrid). Unlike the cards' usage, a failed read is
 * said (`error`): the spending is the card's whole content. Rows of another organisation, read before a
 * switch finished, are never shown.
 */
export function useSpendUsage(orgId: string | null) {
  const [read, setRead] = useState<{ orgId: string; month: string; rows: AiUsageDay[] } | null>(null);
  const [error, setError] = useState(false);
  // Only the latest read counts: the first focus and the mount both read, and an older answer arriving last must not win.
  const latest = useRef(0);
  const load = useCallback(async () => {
    if (!orgId) return;
    const mine = ++latest.current;
    const now = new Date();
    // One day more than whole days back: a change of time could leave the first one out.
    const days = Math.ceil((now.getTime() - FIRST_DAY) / 86_400_000) + 1;
    try {
      const rows = await listAiUsage(supabase, orgId, days, now);
      if (mine !== latest.current) return;
      setRead({ orgId, month: madridMonth(now), rows });
      setError(false);
    } catch {
      if (mine === latest.current) setError(true);
    }
  }, [orgId]);
  useEffect(() => {
    setError(false);
    void load();
  }, [load]);
  // A read started for another organisation is never shown: `latest` moved on with the switch, and `read` names its organisation.
  const mine = read && read.orgId === orgId ? read : null;
  return { rows: mine?.rows ?? [], month: mine?.month ?? madridMonth(), loaded: !!mine, error: error && !!orgId, reload: load };
}

/**
 * How the organisation picks its AI accounts (multiple-ai-accounts.md, decision 2):
 * null until read, or when it could not be read (the list then shows without it).
 * `choose` saves another as the signed-in owner, one save at a time; `error` says
 * when that failed, and clears with the next try or another organisation.
 */
export function useAiPick(orgId: string | null) {
  const [pick, setPick] = useState<AiPick | null>(null);
  const [error, setError] = useState<string | null>(null);
  const current = useRef(orgId);
  current.current = orgId;
  const saving = useRef(false);
  const load = useCallback(async () => {
    setPick(null);
    setError(null);
    if (!orgId) return;
    const read = await getAiPick(supabase, orgId).catch(() => null);
    if (current.current === orgId) setPick(read);
  }, [orgId]);
  useEffect(() => {
    void load();
  }, [load]);
  const choose = useCallback(
    async (next: AiPick) => {
      if (!orgId || saving.current) return;
      saving.current = true;
      setError(null);
      try {
        await setAiPick(supabase, orgId, next);
        if (current.current === orgId) setPick(next);
      } catch {
        if (current.current === orgId) setError('No hemos podido guardarlo. Inténtalo de nuevo.');
      } finally {
        saving.current = false;
      }
    },
    [orgId],
  );
  return { pick, error, choose };
}

/** When this app last asked the engine for each subscription's limits: once per account a while, however often the screen opens. */
const limitsAsked = new Map<string, number>();
const ASK_EVERY_MS = 15 * 60_000;

/** Whether nobody knows where a Claude subscription's week stands: it never said, or its week started again since. */
export const weekUnknown = (c: Connection, now = new Date()) =>
  c.kind === 'ai' && c.provider === 'claude' && c.status !== 'failing' && (!c.limits.sevenDay || renewed(c.limits.sevenDay, now));

/**
 * Asks the engine to read the limits of every Claude subscription whose week nobody knows (a tiny call on it,
 * claudeLimits.ts), so each gets its bar without waiting for an agent to use it, then reads the connections
 * again. `reading` holds the ones being read. A failure leaves the account as it was: the bar is a nicety.
 */
export function useClaudeLimits(orgId: string | null, accounts: readonly Connection[]) {
  const engine = useEngine();
  const [reading, setReading] = useState<ReadonlySet<string>>(new Set());
  const unknown = accounts.filter((a) => weekUnknown(a)).map((a) => a.id);
  const key = unknown.join(',');
  useEffect(() => {
    if (!orgId || !engine || !key) return;
    const now = Date.now();
    const ask = key.split(',').filter((id) => now - (limitsAsked.get(id) ?? 0) >= ASK_EVERY_MS);
    if (ask.length === 0) return;
    for (const id of ask) limitsAsked.set(id, now);
    let current = true;
    setReading((r) => new Set([...r, ...ask]));
    void Promise.all(ask.map((id) => readClaudeLimits(engine, orgId, id).then((r) => r.read, () => false))).then(async (read) => {
      if (read.some(Boolean)) await reloadConnections();
      if (current) setReading((r) => new Set([...r].filter((id) => !ask.includes(id))));
    });
    return () => {
      current = false;
      setReading((r) => new Set([...r].filter((id) => !ask.includes(id))));
    };
  }, [orgId, engine, key]);
  return reading;
}

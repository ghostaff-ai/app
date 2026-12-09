import { describeError, madridMonth } from '@ghostaff/shared';
import type { AiPick, AiUsageDay, Connection } from '@ghostaff/shared';
import { type EngineAccess, getAiPick, listAiUsage, listConnections, setAiPick } from '@ghostaff/shared/services';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

/** An organisation's connections, read from the database as the signed-in person. */
export function useConnections(orgId: string | null) {
  const [items, setItems] = useState<Connection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Which organisation the items belong to, once a first read has finished.
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!orgId) {
      setItems([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setItems(await listConnections(supabase, orgId));
      setError(null);
    } catch (e) {
      setError(describeError(e).text);
    } finally {
      setLoading(false);
      setLoadedFor(orgId);
    }
  }, [orgId]);

  useEffect(() => {
    void load();
    mounted.add(load);
    return () => {
      mounted.delete(load);
    };
  }, [load]);

  /** Read again, here and in every other screen showing connections. */
  const reload = useCallback(() => reloadConnections(), []);

  return { items, loading, loaded: !!orgId && loadedFor === orgId, error, reload };
}

/** How to call the engine as the signed-in person; null when not signed in. */
export function useEngine(): EngineAccess | null {
  const { session } = useAuth();
  const userId = session?.user.id;
  // The token is asked for on each call (accessToken), so a refresh never leaves a screen holding an expired one.
  return useMemo(() => (userId ? { url: engineUrl, token: accessToken } : null), [userId]);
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

/**
 * What each AI account did this month (Madrid), per agent and day, for Empresa's
 * «Gasto en IA». Unlike the cards' usage, a failed read is said (`error`): the
 * spending is the card's whole content. Rows of another organisation, read
 * before a switch finished, are never shown.
 */
export function useMonthAiUsage(orgId: string | null) {
  const [read, setRead] = useState<{ orgId: string; month: string; rows: AiUsageDay[] } | null>(null);
  const [error, setError] = useState(false);
  // Only the latest read counts: the first focus and the mount both read, and an older answer arriving last must not win.
  const latest = useRef(0);
  const load = useCallback(async () => {
    if (!orgId) return;
    const mine = ++latest.current;
    const now = new Date();
    const month = madridMonth(now);
    // Today's day of the month, and one more: listAiUsage counts back in whole days, and a change of time
    // in the month could leave its first day out. monthSpend keeps only this month's.
    const days = Number(now.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }).slice(8, 10)) + 1;
    try {
      const rows = await listAiUsage(supabase, orgId, days, now);
      if (mine !== latest.current) return;
      setRead({ orgId, month, rows });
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

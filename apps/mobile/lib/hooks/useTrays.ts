import { describeError, type Tray, type TrayAction, type TrayItem, withTimeout } from '@ghostaff/shared';
import { answerTrayItem, countTrayItems, listTrays, unanswerTrayItem } from '@ghostaff/shared/services';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../supabase';
import { LIST_GRACE_MS } from './useDecisions';

// The agents' trays (sede-and-trays.md, decision 3): in Decisiones beside the deck, a row per tray with
// items waiting, and each tray's items one at a time. A person's answer is stored at once; the sync
// writes it into the agent's file, and until then «Deshacer» takes it back.

/**
 * How many items wait for this person in the organisation's trays: what the Decisiones tab and the
 * sidebar count beside the decisions, without reading the items. 0 until read, or when it can't be.
 */
export function useTrayCount(orgId: string | null) {
  const [count, setCount] = useState(0);
  const seq = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++seq.current;
    if (!orgId) return setCount(0);
    try {
      const n = await withTimeout(LIST_GRACE_MS, countTrayItems(supabase, orgId));
      if (mine === seq.current) setCount(n);
    } catch {
      // A count is a nicety: the decisions still count without it.
      if (mine === seq.current) setCount(0);
    }
  }, [orgId]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { count, reload };
}

/** The organisation's trays with items waiting for this person, with a reload. */
export function useTrays(orgId: string | null) {
  const [trays, setTrays] = useState<Tray[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Only the latest read sets state: one for an organisation left behind, or overtaken, is dropped.
  const seq = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++seq.current;
    if (!orgId) {
      setTrays([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const list = await withTimeout(LIST_GRACE_MS, listTrays(supabase, orgId));
      if (mine !== seq.current) return;
      setTrays(list);
      setError(null);
    } catch (e) {
      if (mine === seq.current) setError(describeError(e).text);
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { trays, loading, error, reload };
}

/** The database's words for an item that can no longer be answered here, whatever is tried again. */
const GONE = /^(tray item already answered|tray item not found|not one of the tray's actions)$/;

/** The last answer given in a tray, so it can be undone. */
export type TrayMove = { item: TrayItem; action: TrayAction };

/**
 * One tray's items, one at a time: the top one is answered with one of the tray's actions and leaves
 * at once, coming back if the database says no; the last answer can be undone while the agent
 * doesn't have it.
 */
export function useTrayDeck(tray: Tray | null) {
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [last, setLast] = useState<TrayMove | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The latest answer: an earlier one that lands after it doesn't become «Deshacer»'s.
  const seq = useRef(0);
  const items = useMemo(() => (tray?.items ?? []).filter((i) => !gone.has(i.id)), [tray, gone]);

  const leave = (id: string) => setGone((g) => new Set(g).add(id));
  const stay = (id: string) =>
    setGone((g) => {
      const n = new Set(g);
      n.delete(id);
      return n;
    });

  /**
   * True once the database has it; false, with the error said, when it didn't. An item that can no
   * longer be answered here (answered elsewhere, gone, or its action gone) stays out; any other failure
   * brings it back to answer again.
   */
  const answer = useCallback(async (item: TrayItem, action: TrayAction, note?: string): Promise<boolean> => {
    const mine = ++seq.current;
    setError(null);
    setLast(null);
    leave(item.id);
    try {
      await answerTrayItem(supabase, item.id, action.id, note);
      if (mine === seq.current) setLast({ item, action });
      return true;
    } catch (e) {
      const message = (e as { message?: unknown } | null)?.message;
      if (!GONE.test(typeof message === 'string' ? message : '')) stay(item.id);
      setError(describeError(e).text);
      return false;
    }
  }, []);

  const undo = useCallback(async () => {
    if (!last) return;
    seq.current++;
    setError(null);
    setLast(null);
    try {
      await unanswerTrayItem(supabase, last.item.id);
      stay(last.item.id);
    } catch (e) {
      setError(describeError(e).text);
    }
  }, [last]);

  const clearLast = useCallback(() => setLast(null), []);

  return {
    items,
    /** How many left the tray on this screen: the top item is «done + 1 de done + items». */
    done: gone.size,
    last,
    error,
    answer,
    undo,
    clearLast,
  };
}

import { describeError, type Tray, type TrayAction, type TrayItem, withTimeout } from '@ghostaff/shared';
import { answerTrayItem, listTrays, unanswerTrayItem } from '@ghostaff/shared/services';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabase';
import { LIST_GRACE_MS } from './useDecisions';

// The agents' trays (sede-and-trays.md, decision 3): in Decisiones beside the deck, a row per tray with
// items waiting, and each tray's items one at a time. A person's answer is stored at once; the sync
// writes it into the agent's file, and until then «Deshacer» takes it back.

/** How many items wait in these trays: what the Decisiones tab counts beside the decisions. */
export const trayItemCount = (trays: readonly Tray[]): number => trays.reduce((n, t) => n + t.items.length, 0);

/** The organisation's trays with items waiting for this person, with a reload. */
export function useTrays(orgId: string | null) {
  const [trays, setTrays] = useState<Tray[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!orgId) {
      setTrays([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const list = await withTimeout(LIST_GRACE_MS, listTrays(supabase, orgId));
      setTrays(list);
      setError(null);
    } catch (e) {
      setError(describeError(e).text);
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { trays, loading, error, reload };
}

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
  const items = useMemo(() => (tray?.items ?? []).filter((i) => !gone.has(i.id)), [tray, gone]);

  const leave = (id: string) => setGone((g) => new Set(g).add(id));
  const stay = (id: string) =>
    setGone((g) => {
      const n = new Set(g);
      n.delete(id);
      return n;
    });

  /** True once the database has it; false, with the error said, when it refused. */
  const answer = useCallback(async (item: TrayItem, action: TrayAction, note?: string): Promise<boolean> => {
    setError(null);
    setLast(null);
    leave(item.id);
    try {
      await answerTrayItem(supabase, item.id, action.id, note);
      setLast({ item, action });
      return true;
    } catch (e) {
      stay(item.id);
      setError(describeError(e).text);
      return false;
    }
  }, []);

  const undo = useCallback(async () => {
    if (!last) return;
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

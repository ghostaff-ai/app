import { type Collection, type CollectionItem, describeError, withTimeout } from '@ghostaff/shared';
import { listCollections, moveCollectionItem } from '@ghostaff/shared/services';
import { useCallback, useRef, useState } from 'react';
import { supabase } from '../supabase';
import { LIST_GRACE_MS } from './useDecisions';

// An agent's collections on its desk (sede-and-trays.md, decision 6): items in stages a person moves.
// A move shows at once and is stored at once; the sync writes it into the agent's file. «Deshacer»
// moves it back, which takes the move away while the file doesn't have it yet.

/** The last move made on the desk, so it can be undone. */
export interface CollectionMoveDone {
  collectionId: string;
  item: CollectionItem;
  /** The stage it showed in before. */
  from: string;
  to: string;
}

/** Puts an item, as the database now has it or as it should show, in its collection. */
function place(list: Collection[], collectionId: string, item: CollectionItem): Collection[] {
  return list.map((c) => (c.id === collectionId ? { ...c, items: c.items.map((i) => (i.id === item.id ? item : i)) } : c));
}

/** The database's words for a move that can't be made whatever is tried again: the agent changed the collection. */
const GONE = /^(collection item not found|not one of the collection's stages)$/;

export function useCollections(agentId: string | null) {
  const [collections, setCollections] = useState<Collection[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [last, setLast] = useState<CollectionMoveDone | null>(null);
  // Only the latest read, and the latest move, set state: one overtaken is dropped.
  const readSeq = useRef(0);
  const moveSeq = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++readSeq.current;
    if (!agentId) {
      setCollections([]);
      return;
    }
    try {
      const list = await withTimeout(LIST_GRACE_MS, listCollections(supabase, agentId));
      if (mine !== readSeq.current) return;
      setCollections(list);
      setError(null);
    } catch (e) {
      if (mine === readSeq.current) setError(describeError(e).text);
    }
  }, [agentId]);

  const send = useCallback(
    async (collectionId: string, item: CollectionItem, to: string, undoing: boolean): Promise<boolean> => {
      const mine = ++moveSeq.current;
      // A read already on its way would bring the item back where it was.
      readSeq.current++;
      const from = item.stage;
      setMoveError(null);
      setLast(null);
      setCollections((list) => place(list, collectionId, { ...item, stage: to }));
      try {
        const saved = await moveCollectionItem(supabase, item.id, to);
        setCollections((list) => place(list, collectionId, saved));
        if (mine === moveSeq.current && !undoing) setLast({ collectionId, item: saved, from, to });
        return true;
      } catch (e) {
        const message = (e as { message?: unknown } | null)?.message;
        setMoveError(describeError(e).text);
        if (typeof message === 'string' && GONE.test(message)) void reload();
        else setCollections((list) => place(list, collectionId, item));
        return false;
      }
    },
    [reload],
  );

  const move = useCallback((collectionId: string, item: CollectionItem, to: string) => send(collectionId, item, to, false), [send]);

  const undo = useCallback(async () => {
    if (!last) return;
    await send(last.collectionId, last.item, last.from, true);
  }, [last, send]);

  const clearLast = useCallback(() => setLast(null), []);

  return { collections, error, reload, move, undo, last, moveError, clearLast };
}

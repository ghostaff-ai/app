import type { WayInRow, WayKey } from '@ghostaff/shared';
import { answerWayIn, listWaysIn } from '@ghostaff/shared/services';
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../supabase';

/**
 * Dirección's proposals of ways in for the space (direccion-goes-after-you.md): how each was
 * answered, for the cards in its chat, and the answer from a card. Pass null to read nothing.
 */
export function useWaysIn(orgId: string | null) {
  const [rows, setRows] = useState<Partial<Record<WayKey, WayInRow>>>({});
  // The space being shown: an answer for one you already left is dropped.
  const current = useRef(orgId);
  current.current = orgId;

  const reload = useCallback(async () => {
    if (!orgId) return;
    try {
      const got = await listWaysIn(supabase, orgId);
      if (current.current !== orgId) return;
      setRows(Object.fromEntries(got.map((r) => [r.way, r])));
    } catch {
      // The cards keep their buttons; the next message reads it again.
    }
  }, [orgId]);

  useEffect(() => {
    setRows({});
    void reload();
  }, [reload]);

  const answer = useCallback(
    async (way: WayKey, a: 'yes' | 'no' | 'done') => {
      if (!orgId) return;
      // The card answers at once (AGENTS.md, «It feels instant»); refused, what is stored comes back.
      setRows((r) => ({ ...r, [way]: { way, offeredAt: r[way]?.offeredAt ?? new Date().toISOString(), answer: a } }));
      try {
        await answerWayIn(supabase, orgId, way, a);
      } finally {
        await reload();
      }
    },
    [orgId, reload],
  );

  return { rows, reload, answer };
}

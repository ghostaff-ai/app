import { describeError, type Growth, growthGains, type GrowthMeasure, growthOf, type SpaceGrowth } from '@ghostaff/shared';
import { getSpaceGrowth, showGrowth } from '@ghostaff/shared/services';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCached } from '../cache';
import { supabase } from '../supabase';

/**
 * How far Dirección has grown in a space (direccion-goes-after-you.md, decision 8); `counts` and `growth` are null until
 * they are known, and for whoever hid them. `shown` is that person's switch, null until it is known.
 */
export function useGrowth(orgId: string | null) {
  const fetch = useCallback(() => getSpaceGrowth(supabase, orgId!), [orgId]);
  const { data, answered, reload } = useCached<SpaceGrowth | null>(orgId ? `growth:${orgId}` : null, orgId ? fetch : null, null);
  /** What the person has just chosen, until it is stored. */
  const [choosing, setChoosing] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shown = choosing ?? data?.shown ?? null;
  const counts = data && shown ? data.counts : null;
  const growth = useMemo(() => (counts ? growthOf(counts) : null), [counts]);
  const setShown = useCallback(
    async (on: boolean) => {
      setError(null);
      setChoosing(on);
      try {
        await showGrowth(supabase, on);
        await reload();
      } catch (e) {
        setError(describeError(e).text);
      } finally {
        setChoosing(null);
      }
    },
    [reload],
  );
  return { counts, growth, shown, setShown, error, answered, reload };
}

export interface GrowthGain {
  gains: Array<{ measure: GrowthMeasure; by: number }>;
  /** The level it reached with it, when it went up. */
  level: number | null;
}

/**
 * What Dirección has just grown by, for the «+1» line in its chat: what is new since the chat was opened or since the
 * last one told, until the person writes again (`turn` changes). What was kept from another day is no start to count
 * from, so it waits for the network's answer (`answered`).
 */
export function useGrowthGain(orgId: string | null, growth: Growth | null, answered: boolean, turn: string | null): GrowthGain | null {
  const [told, setTold] = useState<{ orgId: string; turn: string | null; gain: GrowthGain } | null>(null);
  const base = useRef<{ orgId: string; growth: Growth } | null>(null);
  const now = useRef(turn);
  now.current = turn;
  useEffect(() => {
    if (!orgId || !growth || !answered) return;
    const before = base.current?.orgId === orgId ? base.current.growth : null;
    base.current = { orgId, growth };
    if (!before) return;
    const gains = growthGains(before, growth);
    if (gains.length) setTold({ orgId, turn: now.current, gain: { gains, level: growth.level > before.level ? growth.level : null } });
  }, [orgId, growth, answered]);
  return told && told.orgId === orgId && told.turn === turn ? told.gain : null;
}

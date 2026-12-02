import type { WayFacts, WayInRow, WayKey } from '@ghostaff/shared';
import type { WaysInStore } from '../../src/waysIn';

/** A WaysInStore in memory, held to the database's rule: a no or a way done is never reopened. */
export function fakeWaysIn(rows: WayInRow[] = [], facts: Partial<WayFacts> = {}, now: () => string = () => new Date().toISOString()) {
  const offers: Array<{ orgId: string; way: WayKey; userId: string }> = [];
  const store: WaysInStore & { offers: typeof offers; rows: (orgId: string) => Promise<WayInRow[]> } = {
    offers,
    async rows() {
      return rows.map((r) => ({ ...r }));
    },
    async offer(orgId, way, userId) {
      offers.push({ orgId, way, userId });
      const r = rows.find((x) => x.way === way);
      if (r && (r.answer === 'no' || r.answer === 'done')) return;
      if (r) Object.assign(r, { offeredAt: now(), answer: null });
      else rows.push({ way, offeredAt: now(), answer: null });
    },
    async facts() {
      return { providers: [], whatsapp: false, checkIn: false, ...facts };
    },
  };
  return store;
}

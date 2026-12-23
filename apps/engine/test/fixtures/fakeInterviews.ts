import { type Interview, type InterviewStore, MAX_NUDGES } from '../../src/interview';

/**
 * An InterviewStore in memory, held to the database's conditions
 * (20261201900000_space_interviews.sql): one row per space, `begin` leaves an existing one alone,
 * `cover` adds keys once each, a nudge is claimed only if nothing moved it since it was read.
 */
export function fakeInterviews(rows: Interview[] = []): InterviewStore & { rows: Map<string, Interview> } {
  const byOrg = new Map(rows.map((r) => [r.orgId, { ...r }]));
  const touch = (r: Interview) => ({ ...r, updatedAt: new Date().toISOString() });
  return {
    rows: byOrg,
    async get(orgId) {
      const r = byOrg.get(orgId);
      return r ? { ...r, covered: [...r.covered] } : null;
    },
    async begin(orgId, status, startedBy) {
      if (byOrg.has(orgId)) return null;
      const r: Interview = { orgId, status, covered: [], nudges: 0, lastNudgedAt: null, startedBy, updatedAt: new Date().toISOString() };
      byOrg.set(orgId, r);
      return { ...r };
    },
    async withdrawOffer(orgId, startedBy) {
      const r = byOrg.get(orgId);
      if (r?.status === 'offered' && r.startedBy === startedBy) byOrg.delete(orgId);
    },
    async cover(orgId, topics) {
      const r = byOrg.get(orgId);
      if (!r) throw new Error('interview_cover: the space has no interview');
      const next = touch({ ...r, covered: [...new Set([...r.covered, ...topics])].sort() });
      byOrg.set(orgId, next);
      return { ...next };
    },
    async update(orgId, patch) {
      const r = byOrg.get(orgId);
      if (!r) return;
      byOrg.set(orgId, touch({ ...r, ...patch }));
    },
    async live() {
      return [...byOrg.values()].filter((r) => r.status === 'offered' || (r.status === 'open' && r.nudges < MAX_NUDGES)).map((r) => ({ ...r }));
    },
    async resetNudges(orgId) {
      const r = byOrg.get(orgId);
      if (r && r.nudges > 0) byOrg.set(orgId, { ...r, nudges: 0 });
    },
    async claimNudge(iv, at) {
      const r = byOrg.get(iv.orgId);
      if (!r || r.nudges !== iv.nudges || r.lastNudgedAt !== iv.lastNudgedAt) return false;
      byOrg.set(iv.orgId, { ...r, nudges: r.nudges + 1, lastNudgedAt: at.toISOString() });
      return true;
    },
  };
}

export function interview(p: Partial<Interview> & { orgId: string }): Interview {
  return { status: 'open', covered: [], nudges: 0, lastNudgedAt: null, startedBy: 'ana', updatedAt: new Date().toISOString(), ...p };
}

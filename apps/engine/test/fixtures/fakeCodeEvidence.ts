// A source's code evidence in memory (CodeEvidenceStore), kept as recordStore.ts's supabaseCodeEvidenceStore keeps
// it in Postgres (codeEvidence.db.test.ts holds the real one to the same): one source, whatever org and repo a call
// names. `tasks` gives the projected mirrored tasks, for mirroredRows.

import { type CodeEvidenceStore, planEvidence, type StoredCommit, type StoredPull, type StoredRoad } from '../../src/codeEvidenceSync';
import type { MirroredTask } from '../../src/codePlans';

export function fakeEvidenceStore(tasks: () => MirroredTask[] = () => []) {
  const state = {
    commits: [] as StoredCommit[],
    pulls: new Map<number, StoredPull>(),
    roads: new Map<string, StoredRoad>(),
    /** The source's `head_branch`, written with the commits. */
    headBranch: null as string | null,
    /** The source's `walk_stuck_sha` and `walk_stuck_failures`. */
    stuck: { sha: null as string | null, failures: 0 },
    /** The source's `evidence_failures` and `evidence_failed_at`. */
    failures: 0,
    failedAt: null as string | null,
    /** How many times each method was called. */
    calls: {} as Record<string, number>,
  };
  const count = (name: string) => {
    state.calls[name] = (state.calls[name] ?? 0) + 1;
  };
  const store: CodeEvidenceStore = {
    async knownShas(_org, _repo, shas) {
      count('knownShas');
      return new Map(state.commits.filter((c) => shas.includes(c.sha)).map((c) => [c.sha, c.seq]));
    },
    async lastSeq() {
      count('lastSeq');
      return state.commits.length ? Math.max(...state.commits.map((c) => c.seq)) : null;
    },
    async mirroredRows() {
      count('mirroredRows');
      return structuredClone(tasks());
    },
    async addCommits(_org, _repo, branch, rows) {
      count('addCommits');
      state.headBranch = branch;
      for (const r of rows) {
        // The primary key and `unique (org_id, repo, seq)`.
        if (state.commits.some((c) => c.sha === r.sha || c.seq === r.seq)) throw new Error(`duplicate commit ${r.sha} (${r.seq})`);
      }
      state.commits.push(...structuredClone(rows));
    },
    async pulls() {
      count('pulls');
      return structuredClone([...state.pulls.values()].filter((p) => p.open));
    },
    async savePulls(_org, _repo, rows) {
      count('savePulls');
      for (const r of rows) state.pulls.set(r.number, structuredClone(r));
    },
    async pending() {
      count('pending');
      return state.commits.filter((c) => c.reachedAt === null).map(({ sha, seq, paths }) => ({ sha, seq, paths: paths && [...paths] }));
    },
    async roads() {
      count('roads');
      return structuredClone([...state.roads.values()]);
    },
    async saveRoad(_org, _repo, road) {
      count('saveRoad');
      // `code_roads_failures`: a failure has its time, and none has none.
      if ((road.failures === 0) !== (road.failedAt === null)) throw new Error(`road ${road.road}: failures ${road.failures} at ${road.failedAt}`);
      state.roads.set(road.road, structuredClone(road));
    },
    async reached(_org, _repo, shas, at) {
      count('reached');
      for (const c of state.commits) if (shas.includes(c.sha) && c.reachedAt === null) c.reachedAt = at;
    },
    async saveFailures(_org, _repo, failures, failedAt) {
      count('saveFailures');
      // `plan_sources_evidence_failures`: a failure has its time, and none has none.
      if ((failures === 0) !== (failedAt === null)) throw new Error(`failures ${failures} at ${failedAt}`);
      state.failures = failures;
      state.failedAt = failedAt;
    },
    async restart() {
      count('restart');
      state.commits = [];
      state.roads.clear();
      state.headBranch = null;
      state.stuck = { sha: null, failures: 0 };
    },
    async saveStuck(_org, _repo, sha, failures) {
      count('saveStuck');
      // `plan_sources_walk_stuck`: a stuck commit has failed, and none has not.
      if ((failures === 0) !== (sha === null)) throw new Error(`stuck ${sha} ${failures}`);
      state.stuck = { sha, failures };
    },
    async evidence() {
      count('evidence');
      return planEvidence(
        state.commits.filter((c) => c.plans.length),
        [...state.pulls.values()].filter((p) => p.open && p.plans.length),
      );
    },
  };
  return { store, state };
}

// A code repo's GitHub in memory (CodeHost), refusing what GitHub refuses as codeHost.ts would: a commit it does not
// hold with a 422, an unknown branch, pull request, workflow or run with a 404 (as GitHub answers them). What it holds is
// in `state`, which a test changes between two ticks. It never pages: each call is one request, as `calls` counts.

import type { CodeCommit, RoadRun } from '../../src/codeEvidence';
import { type CodeHost, HISTORY_PAGE } from '../../src/codeHost';
import { GithubRefused } from '../../src/githubApp';

export interface FakePull {
  number: number;
  title: string;
  headSha: string;
  updatedAt: string;
  files: CodeCommit['files'];
}

/** A completed run: there is no other kind here, as `runs` gives no other. */
export interface FakeRun {
  id: number;
  sha: string;
  at: string;
  /** What started it: `push`, `workflow_dispatch`, `pull_request`… */
  event: string;
  branch: string;
  /** None unless given. */
  jobs?: { name: string; conclusion: string | null; steps?: RoadRun['jobs'][number]['steps'] }[];
}

export interface FakeCode {
  /** The repo's default branch, and the commit at the head of each branch. */
  defaultBranch: string;
  heads: Record<string, string>;
  commits: CodeCommit[];
  /** The open ones. */
  pulls: FakePull[];
  /** The runs of each workflow the repo has, by file name. */
  workflows: Record<string, FakeRun[]>;
}

export function fakeCodeHost(seed: Partial<FakeCode> = {}) {
  const state: FakeCode = { defaultBranch: 'develop', heads: {}, commits: [], pulls: [], workflows: {}, ...seed };
  const found = <T>(value: T | undefined, what: string, status = 404): T => {
    if (value === undefined) throw new GithubRefused(what, status);
    return value;
  };
  /** The requests made to GitHub: one per call, as it never pages. */
  let calls = 0;
  const host: CodeHost = {
    calls: () => calls,
    head: async (branch) => {
      calls++;
      const name = branch ?? state.defaultBranch;
      return { branch: name, sha: found(state.heads[name], `git/ref/heads/${name}`) };
    },
    history: async (sha) => {
      calls++;
      // As git log gives it: the commit, then everything it reaches by any parent, newest first.
      const start = found(state.commits.find((c) => c.sha === sha), `commits?sha=${sha}`);
      const reached = new Map([[start.sha, start]]);
      for (const c of reached.values()) {
        for (const p of c.parents) {
          const parent = state.commits.find((x) => x.sha === p);
          if (parent && !reached.has(p)) reached.set(p, parent);
        }
      }
      const rest = [...reached.values()].slice(1).sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
      return [start, ...rest].slice(0, HISTORY_PAGE).map(({ sha, parents, date, message, author }) => ({ sha, parents: [...parents], date, message, author }));
    },
    commit: async (sha) => {
      calls++;
      return structuredClone(found(state.commits.find((c) => c.sha === sha), `commits/${sha}`, 422));
    },
    openPulls: async () => {
      calls++;
      return state.pulls.map(({ files: _files, ...pull }) => ({ ...pull })).sort((a, b) => a.number - b.number);
    },
    pullFiles: async (number) => {
      calls++;
      return structuredClone(found(state.pulls.find((p) => p.number === number), `pulls/${number}/files`).files);
    },
    runs: async (workflow, branch) => {
      calls++;
      return found(state.workflows[workflow], `actions/workflows/${workflow}/runs`)
        .filter((r) => r.branch === branch)
        // Newest first by id, where GitHub sorts by `created_at`. Harmless here: a test's runs are given in the order
        // they started, so ids grow with it, and the sync does not depend on the order: it judges each run by its
        // `at`, commit and jobs.
        .sort((a, b) => b.id - a.id)
        .slice(0, 20)
        .map(({ id, sha, at, event }) => ({ id, sha, at, event }));
    },
    jobs: async (runId) => {
      calls++;
      const run = found(Object.values(state.workflows).flat().find((r) => r.id === runId), `actions/runs/${runId}/jobs`);
      return structuredClone((run.jobs ?? []).map((job) => ({ ...job, steps: job.steps ?? [] })));
    },
  };
  return { host, state };
}

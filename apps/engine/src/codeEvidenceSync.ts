// A source's code evidence read on the tick (plan «Plan sees the work», slice 2): the I/O around codeEvidence.ts. The
// branch's first parents are walked from its head and stored, linked to a plan or not; the open pull requests are
// linked by their files; and each road some stored commit waits on is followed through its workflow's runs until
// that commit is in beta. What the evidence changes of the tasks is the mirror's to commit (codePlanMirror.ts).

import type { PlanSourceRoad } from '@ghostaff/shared';
import { madridMinute } from '@ghostaff/shared/record';
import { type CodeCommit, commitLinks, commitPr, inBeta, newestRuns, type PlanEvidence, reachedRoad, roadsFor, type RoadRun } from './codeEvidence';
import type { CodeHost } from './codeHost';
import type { PlanSourceRow } from './codePlanMirror';
import type { MirroredTask } from './codePlans';
import { log } from './log';

/** A walked commit as `code_commits` keeps it. */
export interface StoredCommit {
  sha: string;
  /** Its place on the branch, growing. */
  seq: number;
  committedAt: string;
  /** Its author's GitHub account, else their git name; empty when GitHub gives neither. */
  author: string;
  /** Its first line. */
  message: string;
  pr: number | null;
  plans: string[];
  roads: string[];
  reachedAt: string | null;
}

/** A pull request as `code_pulls` keeps it: every open one read, with no plans when it links none. */
export interface StoredPull {
  number: number;
  title: string;
  headSha: string;
  plans: string[];
  open: boolean;
  updatedAt: string;
}

/** A road's last run that proved it, as `code_roads` keeps it. */
export interface StoredRoad {
  road: string;
  sha: string;
  seq: number;
  runId: number;
  runAt: string;
}

/** The database as the evidence needs it (service role); every call is for one source, `(orgId, repo)`. */
export interface CodeEvidenceStore {
  /** The place on the branch of those of `shas` that are stored. */
  knownShas(orgId: string, repo: string, shas: string[]): Promise<Map<string, number>>;
  /** The highest place stored; null before the first walk. */
  lastSeq(orgId: string, repo: string): Promise<number | null>;
  /** The projected tasks that mirror the repo, hidden ones too. */
  mirroredRows(orgId: string, repo: string): Promise<MirroredTask[]>;
  /** Writes the branch read as the source's `head_branch` first (a task's phase names it), then the commits. */
  addCommits(orgId: string, repo: string, branch: string, rows: StoredCommit[]): Promise<void>;
  /** The stored pull requests still open. */
  pulls(orgId: string, repo: string): Promise<StoredPull[]>;
  savePulls(orgId: string, repo: string, rows: StoredPull[]): Promise<void>;
  /** The stored commits not in beta yet, with the roads each waits on. */
  pending(orgId: string, repo: string): Promise<{ sha: string; seq: number; roads: string[] }[]>;
  roads(orgId: string, repo: string): Promise<StoredRoad[]>;
  saveRoad(orgId: string, repo: string, road: StoredRoad): Promise<void>;
  /** Those of `shas` not in beta yet are, since `at`. */
  reached(orgId: string, repo: string, shas: string[], at: string): Promise<void>;
  /** What the linked code says of each plan, by its name. */
  evidence(orgId: string, repo: string): Promise<Map<string, PlanEvidence>>;
}

/** How far back the first walk of a source goes, and how many commits any walk reads at most. */
export const FIRST_WALK_DAYS = 30;
export const WALK_MAX = 500;
/** What `code_commits.message` keeps of a first line. */
const MESSAGE_MAX = 200;

/** A day as a task's `done` is, cut where `today` (plan.ts) cuts it. */
const dayOf = (at: string) => madridMinute(new Date(at)).slice(0, 10);

/**
 * What the linked code says of each plan: the day of its last linked commit (by place on the branch), the day that
 * one reached beta, and whether a linked pull request is open. `commits` and `pulls` are the linked ones.
 */
export function planEvidence(
  commits: { plans: string[]; seq: number; committedAt: string; reachedAt: string | null }[],
  pulls: { plans: string[]; open: boolean }[],
): Map<string, PlanEvidence> {
  const last = new Map<string, (typeof commits)[number]>();
  for (const c of commits) for (const plan of c.plans) if ((last.get(plan)?.seq ?? -Infinity) < c.seq) last.set(plan, c);
  const out = new Map<string, PlanEvidence>();
  for (const [plan, c] of last) out.set(plan, { lastCommitDay: dayOf(c.committedAt), reachedDay: c.reachedAt === null ? null : dayOf(c.reachedAt), openPull: false });
  for (const p of pulls) {
    if (!p.open) continue;
    for (const plan of p.plans) out.set(plan, { ...(out.get(plan) ?? { lastCommitDay: null, reachedDay: null }), openPull: true });
  }
  return out;
}

/** A commit's first line, cut to what the database keeps, never in half a character. */
function firstLine(message: string): string {
  return message.split('\n', 1)[0]!.trimEnd().slice(0, MESSAGE_MAX).replace(/[\uD800-\uDBFF]$/, '');
}

/**
 * The commits to store, oldest first: the first parents from the head back to the first stored one, or on the first
 * walk back `FIRST_WALK_DAYS`; `WALK_MAX` at most. A later walk that meets no stored commit leaves a gap, logged.
 */
async function walk(store: CodeEvidenceStore, host: CodeHost, source: PlanSourceRow, head: string, first: boolean, now: Date): Promise<CodeCommit[]> {
  const since = now.getTime() - FIRST_WALK_DAYS * 86_400_000;
  const walked: CodeCommit[] = [];
  for (let sha: string | undefined = head; sha !== undefined; ) {
    if (!first && (await store.knownShas(source.orgId, source.repo, [sha])).has(sha)) break;
    if (walked.length === WALK_MAX) {
      if (!first) log.warn('engine.plan.evidence.gap', { orgId: source.orgId, repo: source.repo, head, walked: walked.length, next: sha });
      break;
    }
    const c = await host.commit(sha);
    if (first && Date.parse(c.date) < since) break;
    walked.push(c);
    sha = c.parents[0];
  }
  return walked.reverse();
}

/** The open pull requests, each linked by its files, read again only when its head moved. Returns how many linked ones opened or closed. */
async function syncPulls(store: CodeEvidenceStore, host: CodeHost, source: PlanSourceRow): Promise<{ opened: number; closed: number }> {
  const { orgId, repo } = source;
  const open = await host.openPulls();
  const stored = new Map((await store.pulls(orgId, repo)).map((p) => [p.number, p]));
  const save: StoredPull[] = [];
  let opened = 0;
  for (const p of open) {
    const was = stored.get(p.number);
    if (was && was.headSha === p.headSha && was.title === p.title) continue;
    const plans = was && was.headSha === p.headSha ? was.plans : commitLinks(await host.pullFiles(p.number), source.plansDir).plans;
    save.push({ number: p.number, title: p.title, headSha: p.headSha, plans, open: true, updatedAt: p.updatedAt });
    if (plans.length && !was?.plans.length) opened++;
  }
  // GitHub no longer lists it as open: merged or closed.
  const still = new Set(open.map((p) => p.number));
  const gone = [...stored.values()].filter((p) => !still.has(p.number));
  save.push(...gone.map((p) => ({ ...p, open: false })));
  if (save.length) await store.savePulls(orgId, repo, save);
  return { opened, closed: gone.filter((p) => p.plans.length).length };
}

/**
 * The last completed run that proves `road` at a stored commit after `after` (its place on the branch): one at or
 * before it would move the road back (a re-run of an older deploy). A road with a job reads the jobs of each run,
 * the last completed first, until one proves it.
 */
async function lastRun(store: CodeEvidenceStore, host: CodeHost, source: PlanSourceRow, road: PlanSourceRoad, branch: string, after: number): Promise<StoredRoad | null> {
  const runs = await host.runs(road.workflow, branch);
  const seqs = await store.knownShas(source.orgId, source.repo, [...new Set(runs.map((r) => r.sha))]);
  const seqOf = (sha: string) => seqs.get(sha) ?? null;
  const later = runs.filter((r) => (seqOf(r.sha) ?? -Infinity) > after);
  let found: RoadRun | null = null;
  if (road.job === null) found = reachedRoad(later.map((r) => ({ ...r, jobs: null })), seqOf);
  else {
    for (const r of newestRuns(later)) {
      const jobs = (await host.jobs(r.id)).filter((j) => j.name.startsWith(road.job!));
      found = reachedRoad([{ ...r, jobs }], seqOf);
      if (found) break;
    }
  }
  return found && { road: road.name, sha: found.sha, seq: seqOf(found.sha)!, runId: found.id, runAt: found.at };
}

/**
 * Each road some stored commit waits on, followed to its last run that proves it at a later commit than the one
 * stored; then every commit those roads complete is in beta. A road whose runs can't be read is logged and waits.
 */
async function syncRoads(store: CodeEvidenceStore, host: CodeHost, source: PlanSourceRow, branch: string, now: Date): Promise<void> {
  const { orgId, repo } = source;
  const pending = await store.pending(orgId, repo);
  const waiting = new Set(pending.flatMap((c) => c.roads));
  if (!waiting.size) return;
  const saved = new Map((await store.roads(orgId, repo)).map((r) => [r.road, r]));
  for (const road of source.roads) {
    if (!waiting.has(road.name)) continue;
    try {
      const found = await lastRun(store, host, source, road, branch, saved.get(road.name)?.seq ?? -Infinity);
      if (!found) continue;
      await store.saveRoad(orgId, repo, found);
      saved.set(road.name, found);
    } catch (e) {
      log.warn('engine.plan.evidence.runs.failed', { orgId, repo, road: road.name, workflow: road.workflow, error: e });
    }
  }
  const reached = new Map([...saved.values()].map((r) => [r.road, { seq: r.seq, at: r.runAt }]));
  const byAt = new Map<string, string[]>();
  for (const c of pending) {
    const at = inBeta(c, reached, now.toISOString());
    if (at !== null) byAt.set(at, [...(byAt.get(at) ?? []), c.sha]);
  }
  for (const [at, shas] of byAt) await store.reached(orgId, repo, shas, at);
}

/**
 * Reads what changed in a source's code since the last tick and stores it: the commits of `head.branch` up to
 * `head.sha`, the open pull requests, and the roads' runs. `changed` is whether a linked commit was stored or a
 * linked pull request opened or closed; what that changes of the tasks is decided from them (codePlanMirror.ts).
 * Throws when the walk can't be read, storing none of it.
 */
export async function syncEvidence(store: CodeEvidenceStore, host: CodeHost, source: PlanSourceRow, head: { branch: string; sha: string }, now: Date): Promise<{ changed: boolean }> {
  const { orgId, repo } = source;
  const last = await store.lastSeq(orgId, repo);
  const walked = await walk(store, host, source, head.sha, last === null, now);
  const walkedAt = now.toISOString();
  const rows = walked.map((c, i): StoredCommit => {
    const seq = (last ?? 0) + i + 1;
    const roads = roadsFor(c.files, source.roads);
    return {
      sha: c.sha,
      seq,
      committedAt: c.date,
      author: c.author ?? '',
      message: firstLine(c.message),
      pr: commitPr(c.message),
      plans: commitLinks(c.files, source.plansDir).plans,
      roads,
      // Nothing is reached yet at a commit just walked: only one no road applies to is in beta.
      reachedAt: inBeta({ seq, roads }, new Map(), walkedAt),
    };
  });
  if (rows.length) await store.addCommits(orgId, repo, head.branch, rows);

  const pulls = await syncPulls(store, host, source);
  await syncRoads(store, host, source, head.branch, now);

  const linked = rows.filter((r) => r.plans.length).length;
  const changed = linked > 0 || pulls.opened > 0 || pulls.closed > 0;
  if (changed) log.info('engine.plan.evidence.synced', { orgId, repo, headSha: head.sha, commits: rows.length, linked, pullsOpened: pulls.opened, pullsClosed: pulls.closed });
  return { changed };
}

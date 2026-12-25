// A source's code evidence read on the tick (plan «Plan sees the work», slice 2): the I/O around codeEvidence.ts. The
// branch's first parents are walked from its head and stored, linked to a plan or not, a hundred a tick at most; the
// open pull requests are linked by their files; and each road some stored commit waits on is followed through its
// workflow's runs until that commit is in beta. Each of the three fails alone, and a source whose sync failed waits
// before the next (back-off). What the evidence changes of the tasks is the mirror's to commit (codePlanMirror.ts).

import type { PlanSourceRoad } from '@ghostaff/shared';
import { madridMinute } from '@ghostaff/shared/record';
import { type CodeCommit, codePaths, commitLinks, commitPr, inBeta, ofPullRequest, type PlanEvidence, proves, roadReachedAt, roadsFor } from './codeEvidence';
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
  /** Its author's GitHub account, else their git name; null when GitHub gives neither. */
  author: string | null;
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

/** A road the engine followed, as `code_roads` keeps it. */
export interface StoredRoad {
  road: string;
  /** The run that proved it at the furthest commit (`seq`, its place on the branch); null until one did. */
  proved: { sha: string; seq: number; runId: number; runAt: string } | null;
  /** When the newest run it read on a stored commit completed: a run is judged once, and this one and those before are. */
  judgedAt: string | null;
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
  /** The source's evidence syncs failed in a row, and when the last did: none and null once one succeeds. */
  saveFailures(orgId: string, repo: string, failures: number, failedAt: string | null): Promise<void>;
}

/** How far back the first walk of a source goes, and how many commits any walk lists at most. */
export const FIRST_WALK_DAYS = 30;
export const WALK_MAX = 500;
/**
 * How many commits a tick reads whole and stores at most: a long walk is stored over several ticks, so a commit that
 * can't be read costs one batch again, never the whole walk, out of the installation's calls (5,000 an hour, shared
 * with its agents).
 */
export const COMMITS_PER_TICK = 100;
/** The longest a source whose evidence failed waits before the next sync, in minutes. */
const BACK_OFF_MAX = 60;
/** What `code_commits.message` keeps of a first line. */
const MESSAGE_MAX = 200;

/** How long a source waits after `failures` evidence syncs failed in a row, in minutes: 1, 2, 4 … 60 at most. */
export const backOffMinutes = (failures: number) => (failures === 0 ? 0 : Math.min(2 ** (failures - 1), BACK_OFF_MAX));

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

/** What one sync stored, as it stored it: a step that fails still says what it stored before. */
interface Tally {
  /** Commits stored, and those of them linked to a plan. */
  commits: number;
  linked: number;
  /** Commits walked and not stored yet: the next ticks store them. */
  left: number;
  pullsSaved: number;
  /** Linked pull requests that opened or closed. */
  pullsOpened: number;
  pullsClosed: number;
  roadsSaved: number;
  /** Commits that reached beta. */
  reached: number;
}

/**
 * The first parents from the head that are not stored, newest first: back to the first stored one, or on the first
 * walk back `FIRST_WALK_DAYS`; `WALK_MAX` at most. Only the history is read, a page at a time, and the store asked
 * once per page which of its commits it holds. A later walk that meets no stored commit leaves a gap, logged.
 */
async function unstored(store: CodeEvidenceStore, host: CodeHost, source: PlanSourceRow, head: string, first: boolean, now: Date): Promise<string[]> {
  const { orgId, repo } = source;
  const known = async (shas: string[]) => (first ? new Map<string, number>() : store.knownShas(orgId, repo, shas));
  // Most ticks: the head is stored already, and GitHub is not asked.
  if ((await known([head])).has(head)) return [];
  const since = now.getTime() - FIRST_WALK_DAYS * 86_400_000;
  const chain: string[] = [];
  for (let sha: string | undefined = head; sha !== undefined; ) {
    if (chain.length === WALK_MAX) {
      if (!first && !(await known([sha])).has(sha)) log.warn('engine.plan.evidence.gap', { orgId, repo, head, walked: chain.length, next: sha });
      break;
    }
    const page: Map<string, Pick<CodeCommit, 'sha' | 'parents' | 'date'>> = new Map((await host.history(sha)).map((c) => [c.sha, c]));
    // The page's first parents from `sha`: a merged branch's own commits are in the page too, and passed over.
    const part: string[] = [];
    let old = false;
    for (let c = page.get(sha); c && chain.length + part.length < WALK_MAX; c = page.get(c.parents[0] ?? '')) {
      if (first && Date.parse(c.date) < since) {
        old = true;
        break;
      }
      part.push(c.sha);
    }
    if (!part.length && !old) throw new Error(`${repo}: GitHub's history of ${sha} does not start at it`);
    const stored = await known(part);
    const cut = part.findIndex((s) => stored.has(s));
    chain.push(...(cut === -1 ? part : part.slice(0, cut)));
    if (cut !== -1 || old) break;
    sha = page.get(part.at(-1)!)!.parents[0];
  }
  return chain;
}

/**
 * Stores the oldest `COMMITS_PER_TICK` commits of the walk not stored yet, each read whole, oldest first with their
 * place on the branch, links and roads, in one call; for a commit no road applies to, in beta now. One that can't be
 * read stores none of them, and the next tick reads only them again. The rest wait for the next ticks, whose walk
 * stops at the newest stored.
 */
async function syncCommits(store: CodeEvidenceStore, host: CodeHost, source: PlanSourceRow, roads: PlanSourceRoad[], head: { branch: string; sha: string }, now: Date, tally: Tally): Promise<void> {
  const { orgId, repo } = source;
  const last = await store.lastSeq(orgId, repo);
  const chain = await unstored(store, host, source, head.sha, last === null, now);
  const batch = chain.slice(-COMMITS_PER_TICK).reverse();
  const walked: CodeCommit[] = [];
  for (const sha of batch) walked.push(await host.commit(sha));
  const walkedAt = now.toISOString();
  const rows = walked.map((c, i): StoredCommit => {
    const seq = (last ?? 0) + i + 1;
    const applies = roadsFor(codePaths(c.files), roads);
    return {
      sha: c.sha,
      seq,
      committedAt: c.date,
      author: c.author,
      message: firstLine(c.message),
      pr: commitPr(c.message),
      plans: commitLinks(c.files, source.plansDir).plans,
      roads: applies,
      // Nothing is reached yet at a commit just walked: only one no road applies to is in beta.
      reachedAt: inBeta({ seq, roads: applies }, new Map(), walkedAt),
    };
  });
  tally.left = chain.length - batch.length;
  if (!rows.length) return;
  await store.addCommits(orgId, repo, head.branch, rows);
  tally.commits = rows.length;
  tally.linked = rows.filter((r) => r.plans.length).length;
}

/**
 * The open pull requests, each linked by its files, read again only when its head moved; those no longer open are
 * marked closed. When one's files can't be read, those read before it are kept (each stands alone, and the list of
 * open ones was read whole) and the error thrown: the next tick reads that one and those after it.
 */
async function syncPulls(store: CodeEvidenceStore, host: CodeHost, source: PlanSourceRow, tally: Tally): Promise<void> {
  const { orgId, repo } = source;
  const open = await host.openPulls();
  const stored = new Map((await store.pulls(orgId, repo)).map((p) => [p.number, p]));
  // GitHub no longer lists it as open: merged or closed.
  const still = new Set(open.map((p) => p.number));
  const gone = [...stored.values()].filter((p) => !still.has(p.number)).map((p) => ({ ...p, open: false }));
  const read: StoredPull[] = [];
  let opened = 0;
  let failure: { error: unknown } | null = null;
  for (const p of open) {
    const was = stored.get(p.number);
    if (was && was.headSha === p.headSha && was.title === p.title) continue;
    let plans: string[];
    try {
      plans = was && was.headSha === p.headSha ? was.plans : commitLinks(await host.pullFiles(p.number), source.plansDir).plans;
    } catch (error) {
      failure = { error };
      break;
    }
    read.push({ number: p.number, title: p.title, headSha: p.headSha, plans, open: true, updatedAt: p.updatedAt });
    if (plans.length && !was?.plans.length) opened++;
  }
  const save = [...read, ...gone];
  if (save.length) await store.savePulls(orgId, repo, save);
  tally.pullsSaved = save.length;
  tally.pullsOpened = opened;
  tally.pullsClosed = gone.filter((p) => p.plans.length).length;
  if (failure) throw failure.error;
}

/**
 * Judges the runs of `road` not judged yet: those on a stored commit at `from` or later (the first commit waiting on
 * it), each once, reading its jobs. A pull request's run is passed over unread: it deploys nothing. Returns the runs that prove it, and the road as it is to be
 * kept: the proving run at the furthest commit, when further than the one kept (a re-run of older code never moves it
 * back), and the newest completion judged; null when nothing changed. Runs judged that prove nothing are logged.
 */
async function judgeRoad(
  store: CodeEvidenceStore,
  host: CodeHost,
  source: PlanSourceRow,
  road: PlanSourceRoad,
  branch: string,
  from: number,
  kept: StoredRoad | undefined,
): Promise<{ proofs: { seq: number; at: string }[]; road: StoredRoad | null }> {
  const { orgId, repo } = source;
  const judgedAt = kept?.judgedAt ?? null;
  const fresh = (await host.runs(road.workflow, branch)).filter((r) => !ofPullRequest(r) && (judgedAt === null || Date.parse(r.at) > Date.parse(judgedAt)));
  if (!fresh.length) return { proofs: [], road: null };
  const seqs = await store.knownShas(orgId, repo, [...new Set(fresh.map((r) => r.sha))]);
  // A run on a commit not walked yet says nothing of the branch, and is judged once it is.
  const onStored = fresh.filter((r) => seqs.has(r.sha));
  if (!onStored.length) return { proofs: [], road: null };
  const useful = onStored.filter((r) => seqs.get(r.sha)! >= from);
  const proving: { sha: string; seq: number; runId: number; runAt: string }[] = [];
  for (const r of useful) {
    const jobs = (await host.jobs(r.id)).filter((j) => j.name.startsWith(road.job));
    if (proves({ ...r, jobs }, road.step)) proving.push({ sha: r.sha, seq: seqs.get(r.sha)!, runId: r.id, runAt: r.at });
  }
  if (useful.length && !proving.length) {
    log.warn('engine.plan.evidence.road.unproven', { orgId, repo, road: road.name, workflow: road.workflow, job: road.job, runs: useful.map((r) => r.id) });
  }
  const furthest = proving.reduce<(typeof proving)[number] | null>((best, p) => (!best || p.seq > best.seq || (p.seq === best.seq && Date.parse(p.runAt) < Date.parse(best.runAt)) ? p : best), null);
  const proved = furthest && (!kept?.proved || furthest.seq > kept.proved.seq) ? furthest : (kept?.proved ?? null);
  const newest = onStored.reduce((max, r) => (Date.parse(r.at) > Date.parse(max) ? r.at : max), onStored[0]!.at);
  return { proofs: proving.map((p) => ({ seq: p.seq, at: p.runAt })), road: { road: road.name, proved, judgedAt: newest } };
}

/**
 * The commits not in beta yet, and the roads in the source's settings they still wait on: a road waits when some
 * pending commit is past the commit it was last proved at. Each of those is judged (judgeRoad); then a pending commit
 * is in beta once each of its roads still in the settings reached it, at the latest of the times each did. A road
 * gone from the settings holds no commit back. A road whose runs can't be read is logged and waits; those are
 * returned.
 */
async function syncRoads(store: CodeEvidenceStore, host: CodeHost, source: PlanSourceRow, roads: PlanSourceRoad[], branch: string, now: Date, tally: Tally): Promise<{ unread: string[] }> {
  const { orgId, repo } = source;
  const pending = await store.pending(orgId, repo);
  if (!pending.length) return { unread: [] };
  const configured = new Map(roads.map((r) => [r.name, r]));
  const kept = new Map((await store.roads(orgId, repo)).map((r) => [r.road, r]));
  const provedAt = (road: string) => kept.get(road)?.proved?.seq ?? -Infinity;
  // Each road waited on, with the first commit that waits on it.
  const from = new Map<string, number>();
  for (const c of pending) {
    for (const road of c.roads) if (configured.has(road) && c.seq > provedAt(road)) from.set(road, Math.min(from.get(road) ?? Infinity, c.seq));
  }
  const proofs = new Map<string, { seq: number; at: string }[]>();
  const unread: string[] = [];
  for (const [name, seq] of from) {
    const road = configured.get(name)!;
    try {
      const judged = await judgeRoad(store, host, source, road, branch, seq, kept.get(name));
      proofs.set(name, judged.proofs);
      if (!judged.road) continue;
      await store.saveRoad(orgId, repo, judged.road);
      kept.set(name, judged.road);
      tally.roadsSaved++;
    } catch (e) {
      unread.push(name);
      log.warn('engine.plan.evidence.runs.failed', { orgId, repo, road: name, workflow: road.workflow, error: e });
    }
  }
  const byAt = new Map<string, string[]>();
  for (const c of pending) {
    const roads = c.roads.filter((r) => configured.has(r));
    const reached = new Map<string, { seq: number; at: string }>();
    for (const road of roads) {
      const proved = kept.get(road)?.proved;
      const at = roadReachedAt(c.seq, [...(proofs.get(road) ?? []), ...(proved ? [{ seq: proved.seq, at: proved.runAt }] : [])]);
      if (at !== null) reached.set(road, { seq: c.seq, at });
    }
    const at = inBeta({ seq: c.seq, roads }, reached, now.toISOString());
    if (at !== null) byAt.set(at, [...(byAt.get(at) ?? []), c.sha]);
  }
  for (const [at, shas] of byAt) {
    await store.reached(orgId, repo, shas, at);
    tally.reached += shas.length;
  }
  return { unread };
}

/**
 * Reads what changed in a source's code since the last tick and stores it, in three steps that each fail alone: the
 * commits of `head.branch` up to `head.sha` (a batch a tick), the open pull requests, and the roads' runs. A source
 * whose roads are not set is not read: without them every commit would be in beta once walked. After a sync where a
 * step failed (logged) the source waits `backOffMinutes` before the next; one without failure forgets them. One line
 * says what a sync that did anything stored and how many GitHub calls it made. `changed` is whether a linked commit
 * was stored or a linked pull request opened or closed; what that changes of the tasks is decided from them
 * (codePlanMirror.ts).
 */
export async function syncEvidence(store: CodeEvidenceStore, host: CodeHost, source: PlanSourceRow, head: { branch: string; sha: string }, now: Date): Promise<{ changed: boolean }> {
  const { orgId, repo, roads } = source;
  if (roads === null) {
    log.info('engine.plan.evidence.unconfigured', { orgId, repo, reason: 'its roads are not set' });
    return { changed: false };
  }
  const failedAt = source.evidenceFailedAt === null ? null : Date.parse(source.evidenceFailedAt);
  if (failedAt !== null && now.getTime() < failedAt + backOffMinutes(source.evidenceFailures) * 60_000) return { changed: false };

  const before = host.calls();
  const tally: Tally = { commits: 0, linked: 0, left: 0, pullsSaved: 0, pullsOpened: 0, pullsClosed: 0, roadsSaved: 0, reached: 0 };
  const failures = source.evidenceFailures + 1;
  const failed: string[] = [];
  const step = async (name: string, run: () => Promise<void>) => {
    try {
      await run();
    } catch (e) {
      failed.push(name);
      log.error('engine.plan.evidence.failed', { orgId, repo, step: name, headSha: head.sha, failures, retryInMinutes: backOffMinutes(failures), error: e });
    }
  };
  await step('walk', () => syncCommits(store, host, source, roads, head, now, tally));
  await step('pulls', () => syncPulls(store, host, source, tally));
  await step('roads', async () => {
    // Each road whose runs can't be read is logged already; the others went on.
    if ((await syncRoads(store, host, source, roads, head.branch, now, tally)).unread.length) failed.push('runs');
  });

  if (failed.length) await store.saveFailures(orgId, repo, failures, now.toISOString());
  else if (source.evidenceFailures > 0) await store.saveFailures(orgId, repo, 0, null);

  const stored = tally.commits + tally.pullsSaved + tally.roadsSaved + tally.reached;
  if (stored > 0 || failed.length) log.info('engine.plan.evidence.synced', { orgId, repo, headSha: head.sha, calls: host.calls() - before, ...tally, failed });
  return { changed: tally.linked > 0 || tally.pullsOpened > 0 || tally.pullsClosed > 0 };
}

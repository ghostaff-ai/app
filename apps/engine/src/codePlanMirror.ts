// A code repo's plans mirrored as tasks of the organisation's plan (plan «Plan sees the work», slices 1 and 2): the
// I/O around codePlans.ts and codeEvidence.ts. On every tick each source's code evidence is read (codeEvidenceSync.ts)
// and, once its head moved, every plan of its plans folder, the ready and ongoing ones' text for their titles (an
// idea is never read). The record's tasks that mirror that repo are found in the record itself, and what the plans
// and the evidence change goes in one commit signed by Ghostaff (commitPlan, which projects it). A source that fails
// commits nothing and keeps its head, and waits before the next try (back-off); the others go on.

import type { PlanSourceRoad } from '@ghostaff/shared';
import { PLAN_ID, PLAN_DIR, readPlanTask, type ReadPlanTask, TASKS_DIR, writePlanTask } from '@ghostaff/shared/record';
import { evidenceChanges, withEvidence } from './codeEvidence';
import { backingOff, backOffMinutes, type CodeEvidenceStore, syncEvidence } from './codeEvidenceSync';
import { type CodeHost, githubCodeHost } from './codeHost';
import { type CodePlan, codePlanOf, codePlanTitle, type MirroredTask, mirrorChanges } from './codePlans';
import type { FreshRepoToken } from './githubApp';
import { log } from './log';
import { commitPlan, type PlanAt, type PlanDeps, today } from './plan';
import { githubRepo, type RecordRepo, recordRepoOf, type RecordSyncDeps } from './recordSync';

/** A code repo whose plans an organisation's plan mirrors (`plan_sources`). */
export interface PlanSourceRow {
  orgId: string;
  repo: string;
  /** Its folder of plans, with `ideas/`, `ready/` and `ongoing/` in it. */
  plansDir: string;
  shown: boolean;
  /** The last commit mirrored; null until the first. */
  headSha: string | null;
  /** The branch to read; null for the repo's default. */
  branch: string | null;
  /**
   * The ways a change reaches `doneEnv`. Null while not set, or when the engine refused any of them: no evidence is
   * read (fail closed). Empty when set so: nothing deploys, and a commit is in `doneEnv` once walked.
   */
  roads: PlanSourceRoad[] | null;
  /** Why the engine refused a road of the settings, one line each in Spanish; none when it refused none. */
  roadsRefused: string[];
  doneEnv: string;
  /** The evidence syncs that failed in a row (codeEvidenceSync.ts waits after them), and when the last did. */
  evidenceFailures: number;
  evidenceFailedAt: string | null;
  /** The branch its stored commits were walked on; null before the first walk, and once the walk starts again. */
  headBranch: string | null;
  /** The commit the evidence's walk is stuck on, and on how many syncs in a row it failed to be read; null and none if not. */
  walkStuckSha: string | null;
  walkStuckFailures: number;
  /** The mirrors that failed in a row, or found its organisation unreachable, and when the last did: it waits after them. */
  mirrorFailures: number;
  mirrorFailedAt: string | null;
}

/** The database as the mirror needs it (service role). */
export interface PlanSourceStore {
  /** Every source of an organisation that is not closing. */
  sources(): Promise<PlanSourceRow[]>;
  /**
   * The source's head mirrored, now. Its branch is the evidence's to write (`CodeEvidenceStore.addCommits`), so it
   * always names the branch the stored commits were walked on, and a walk started again that failed is tried again.
   */
  mirrored(orgId: string, repo: string, headSha: string): Promise<void>;
  /** The source's mirrors failed in a row, and when the last did: none and null once one succeeds. */
  saveMirrorFailures(orgId: string, repo: string, failures: number, failedAt: string | null): Promise<void>;
}

/** What a source is read and written through, all with one token that can only read the code repo. */
export interface SourceRepos {
  /** The organisation's record. */
  record: RecordRepo;
  /** The code repo's files. */
  code: RecordRepo;
  /** The code repo's commits, pull requests and runs. */
  host: CodeHost;
}

/** How the tick reaches a source; null when it can't. */
export type SourceReach = (orgId: string, repo: string) => Promise<SourceRepos | null>;

/**
 * Every plan of the repo at `head`. Throws when the folder is missing or anything can't be read: a plan left out
 * would be taken as gone and its task retired.
 */
async function codePlansAt(code: RecordRepo, source: PlanSourceRow, head: string): Promise<CodePlan[]> {
  const files = await code.tree(source.plansDir, head);
  // git keeps no empty folder: no files is no folder.
  if (!files.length) throw new Error(`${source.repo} has no ${source.plansDir} at ${head}`);
  const plans: CodePlan[] = [];
  for (const f of files) {
    const what = codePlanOf(f.path);
    if (!what) continue;
    if (!PLAN_ID.test(what.plan)) {
      log.warn('engine.plan.mirror.skipped', { orgId: source.orgId, repo: source.repo, path: f.path, reason: 'its name is no id: lower case, digits and dashes' });
      continue;
    }
    const raw = what.stage === 'ideas' ? '' : await code.blob(f.sha);
    plans.push({ ...what, title: codePlanTitle(raw, what.plan), path: f.path, sha: f.sha });
  }
  return plans;
}

/**
 * The record's tasks at this head that mirror `repo`, with their files' text. A row whose blob is the file's says
 * whether it mirrors; any other file is read. One that can't be read and mirrored a plan, as far as its row knows,
 * holds that plan back (`held`): mirroring it could give the plan a second task.
 */
async function mirroredAt(deps: PlanDeps, record: RecordRepo, at: PlanAt, source: PlanSourceRow) {
  const rows = new Map((await deps.store.planFiles(source.orgId)).tasks.map((t) => [t.recordId, t]));
  const tasks: MirroredTask[] = [];
  const raws = new Map<string, string>();
  const held = new Set<string>();
  for (const [id, sha] of await at.blobs('task')) {
    const row = rows.get(id);
    if (row?.sha === sha && row.source?.repo !== source.repo) continue;
    const raw = await record.blob(sha);
    let task: ReadPlanTask;
    try {
      task = readPlanTask(raw);
    } catch (e) {
      if (row?.source?.repo === source.repo) held.add(row.source.plan);
      log.warn('engine.plan.mirror.unreadable', { orgId: source.orgId, repo: source.repo, path: `${TASKS_DIR}/${id}.yaml`, error: e });
      continue;
    }
    if (task.source?.repo !== source.repo) continue;
    tasks.push({ id, source: task.source, state: task.state, title: task.title, done: task.done });
    raws.set(id, raw);
  }
  return { tasks, raws, held };
}

/**
 * Mirrors one source's code repo into the record. Its evidence is read first (syncEvidence, whose steps fail alone
 * and back off; anything else that fails there is logged and the mirror goes on with the evidence already stored);
 * then, when its head moved, its plans, on every tick whatever the evidence's back-off. One commit writes every task
 * to create or update: the plans' changes, then the evidence's over the tasks as those left them, none when nothing
 * changed. With the head where it was, the record is read only when
 * the evidence changes a projected task, so a commit that failed is tried again on the next tick. `said` is what the
 * evidence said once in this engine process (syncEvidence). Returns how many tasks changed and the head read.
 */
export async function mirrorSource(
  deps: PlanDeps,
  store: CodeEvidenceStore,
  repos: SourceRepos,
  source: PlanSourceRow,
  said: Set<string>,
): Promise<{ changed: number; head: { branch: string; sha: string } }> {
  const { orgId, repo } = source;
  const head = await repos.host.head(source.branch);
  try {
    await syncEvidence(store, repos.host, source, head, deps.now?.() ?? new Date(), said);
  } catch (e) {
    // The database, most likely: syncEvidence keeps GitHub's failures to itself. The plans still mirror, on the
    // evidence already stored; the next tick reads it again.
    log.error('engine.plan.evidence.failed', { orgId, repo, headSha: head.sha, error: e });
  }
  const plans = head.sha === source.headSha ? null : await codePlansAt(repos.code, source, head.sha);
  const evidence = await store.evidence(orgId, repo);
  if (!plans && !evidenceChanges(await store.mirroredRows(orgId, repo), evidence).length) return { changed: 0, head };
  const changed = await commitPlan(deps, repos.record, orgId, async (at) => {
    const { tasks, raws, held } = await mirroredAt(deps, repos.record, at, source);
    const mirrored = plans
      ? mirrorChanges(
          plans.filter((p) => !held.has(p.plan)),
          tasks,
          await at.ids('task'),
          today(deps),
          repo,
          evidence,
        )
      : [];
    const changes = withEvidence(mirrored, tasks, evidence);
    for (const c of changes) {
      const raw = c.kind === 'create' ? null : raws.get(c.id);
      if (raw === undefined) throw new Error(`${PLAN_DIR}: the task ${c.id} to update was not read`);
      at.put('task', c.id, writePlanTask(raw, c.file));
    }
    const count = changes.length === 1 ? '1 plan' : `${changes.length} planes`;
    return { message: `plan: Ghostaff refleja ${count} de ${repo}`, result: changes.length };
  });
  return { changed, head };
}

/**
 * A source that failed to mirror, or whose organisation can't be reached, as the database is to keep it: one failure
 * more, now, so the tick skips it for `backOffMinutes` (`say` logs it, once per wait). A failure to save that is
 * logged too: the source is then tried again on the next tick.
 */
async function mirrorFailed(sources: PlanSourceStore, source: PlanSourceRow, now: Date, say: (wait: { failures: number; retryInMinutes: number }) => void) {
  const failures = source.mirrorFailures + 1;
  say({ failures, retryInMinutes: backOffMinutes(failures) });
  try {
    await sources.saveMirrorFailures(source.orgId, source.repo, failures, now.toISOString());
  } catch (e) {
    log.error('engine.plan.mirror.failed', { orgId: source.orgId, repo: source.repo, step: 'back-off', error: e });
  }
}

/**
 * Every source, one at a time: a source that fails is logged and the rest go on; its head is written only once
 * mirrored, so a later tick tries it again. One that failed, or whose organisation couldn't be reached, waits
 * `backOffMinutes` after it, reading neither its plans nor its evidence, so a broken source is said once per wait, an
 * hour at most, not every minute; one mirrored without failure forgets them. An organisation that can't be reached
 * is said once a tick. `said` is what the evidence said once in this engine process, kept by the server across
 * ticks (syncEvidence). Returns how many tasks changed.
 */
export async function mirrorAll(deps: PlanDeps, sources: PlanSourceStore, evidence: CodeEvidenceStore, reach: SourceReach, said: Set<string>): Promise<number> {
  let changed = 0;
  const unreached = new Set<string>();
  for (const source of await sources.sources()) {
    const { orgId, repo } = source;
    const now = deps.now?.() ?? new Date();
    if (backingOff(source.mirrorFailures, source.mirrorFailedAt, now)) continue;
    try {
      const repos = await reach(orgId, repo);
      if (!repos) {
        await mirrorFailed(sources, source, now, (wait) => {
          if (!unreached.has(orgId)) log.warn('engine.plan.mirror.unreachable', { orgId, repo, reason: 'no record this engine reaches, or no GitHub installation', ...wait });
          unreached.add(orgId);
        });
        continue;
      }
      const done = await mirrorSource(deps, evidence, repos, source, said);
      const moved = done.head.sha !== source.headSha;
      if (moved) await sources.mirrored(orgId, repo, done.head.sha);
      if (source.mirrorFailures > 0) await sources.saveMirrorFailures(orgId, repo, 0, null);
      if (!moved && !done.changed) continue;
      changed += done.changed;
      log.info('engine.plan.mirror.succeeded', { orgId, repo, headSha: done.head.sha, changed: done.changed });
    } catch (e) {
      await mirrorFailed(sources, source, now, (wait) => log.error('engine.plan.mirror.failed', { orgId, repo, ...wait, error: e }));
    }
  }
  return changed;
}

/**
 * How the tick reaches a source: the organisation's record wherever it is, and its code repo on GitHub through
 * the organisation's installation, its files and its commits, pull requests and runs, with one token that can only
 * read them (`evidence`): the server gives a cached one (cachedRepoToken), so it is minted once an hour per repo, not
 * every tick. Null without the GitHub App, a record this engine reaches or an installation.
 */
export function codeReach(sync: RecordSyncDeps, token: FreshRepoToken | null): SourceReach {
  return async (orgId, repo) => {
    if (!token) return null;
    const org = await sync.store.orgWithRecord(orgId);
    if (!org?.installation) return null;
    const record = await recordRepoOf(sync, orgId);
    if (!record) return null;
    const minted = await token(org.installation, repo, 'evidence');
    return { record, code: githubRepo(repo, minted.token, sync.fetch), host: githubCodeHost(repo, minted.token, sync.fetch) };
  };
}

// The sync on a schedule (docs/plans/ongoing/ordago-agents-in-ghostaff.md, step 1):
// an organisation's `por-decidir/` read from its record (GitHub, or our record store) into the
// database, and the answers given in the app written back into the record in
// one commit, the way apps/sync does it from a checkout. Through the host's API,
// with no clone, so it fits in the engine's tick.
//
// The record wins (packages/shared/src/record/sync.ts). A write-back is a
// commit on top of the head it read: if someone pushed meanwhile, GitHub
// refuses the fast-forward and the next tick tries again on the new head.

import { createHash } from 'node:crypto';
import { type Block, MAX_PHOTO_DAYS, type PhotoProposal, type SkippedBlock, type WidgetSettings } from '@ghostaff/shared';
import {
  AGENT_PHOTO_FILE,
  agentInstructionsPath,
  appendHistoryRow,
  DECISIONS_DIR,
  describeExternalSync,
  describeSync,
  EXTERNAL_DIR,
  type DecisionProblem,
  type ExternalSyncPlan,
  type ExternalSyncRow,
  isExternalFile,
  planExternalSync,
  HISTORY_PATH,
  historyRow,
  MAX_INSTRUCTIONS,
  planSync,
  readDecision,
  photoDayOf,
  photoDayPath,
  readPhoto,
  readWidgetSettings,
  type RecordFile,
  recordIdFromPath,
  type SyncAgent,
  type SyncPlan,
  WIDGET_SETTINGS_FILE,
  widgetSettingsPath,
  writeAnswer,
  writeWidgetSettings,
} from '@ghostaff/shared/record';
import { gitBlobSha } from './memory';
import type { DecisionRow } from '@ghostaff/shared/services';
import { type ForgejoConfig, forgejoRepo, type ListedCommit, recordCommits } from './forgejo';
import { log } from './log';
import type { MemoryDeps, MemoryStore } from './memory';
import { FETCH_AT_ONCE, mapAtOnce, projectRecord, type RecordFilesStore } from './recordFiles';
import { GITHUB_API, githubHeaders, type RepoTokens } from './githubApp';
import { projectTrays, type TrayStore } from './trays';
import { type CollectionStore, projectCollections } from './collections';
import { type PlanStore, projectPlan } from './plan';

type Fetch = typeof fetch;

/**
 * An organisation with a record: in our record store (`ghostaff`, a repo made with the organisation,
 * docs/plans/ongoing/record-store.md), or on GitHub as the master it brought (`github`, through our
 * GitHub App's installation). `installation` is the organisation's GitHub installation, apart from its
 * record (ordago-record-flip.md, A): what reaches its other repos; required on GitHub, optional in our store.
 */
export type RecordOrg = { id: string; slug: string; repo: string } & ({ host: 'github'; installation: number } | { host: 'ghostaff'; installation?: number });

/** An organisation still without a record: the tick gives it one in our record store. */
export interface OrgWithoutRecord {
  id: string;
  slug: string;
  name: string;
}

/** An agent as the sync projects its instructions (agentInstructionsPath). */
/** People's widget settings as the database keeps them: what they are, and the blob of the file they came from. */
export interface KnownWidgetSettings {
  settings: WidgetSettings;
  sha: string | null;
}

/** An agent's panel of one day as the sync writes it (`agent_photo_days`). */
export interface PhotoDayRow {
  orgId: string;
  agentId: string;
  day: string;
  blocks: Block[];
  skipped: SkippedBlock[];
  sha: string;
  updatedAt: string;
}

/** An agent's photo as the sync writes it (`agent_photos`). */
export interface PhotoRow {
  orgId: string;
  agentId: string;
  blocks: Block[];
  /** The block it proposes, waiting for a person's answer (agent-photo.md, PR 3). */
  proposal: PhotoProposal | null;
  /** What people put away from the app. */
  archived: Block[];
  skipped: SkippedBlock[];
  sha: string;
  updatedAt: string;
}

export interface InstructedAgent {
  id: string;
  slug: string;
  task: string | null;
  /** Whether `task` is the projection of its file in the record. */
  taskInRecord: boolean;
  /** Whether `task` is owed to the record: an agent just started, or new instructions an owner approved, whose file the engine has not written yet. */
  taskUnwritten: boolean;
}

/** The database as the sync needs it (service role); each agent's trays (trays.ts), collections (collections.ts) and the plan (plan.ts) among it. */
export interface RecordSyncStore extends TrayStore, CollectionStore, PlanStore {
  orgsWithRecord(): Promise<RecordOrg[]>;
  orgWithRecord(orgId: string): Promise<RecordOrg | null>;
  orgsWithoutRecord(): Promise<OrgWithoutRecord[]>;
  /** Marks the organisation's record as made in our record store; false when it got one meanwhile. */
  setOwnRecord(orgId: string, repo: string): Promise<boolean>;
  decisions(orgId: string): Promise<DecisionRow[]>;
  /** Every agent of the organisation, to point each decision at the one that asked. */
  agents(orgId: string): Promise<SyncAgent[]>;
  apply(plan: SyncPlan): Promise<void>;
  /** What each agent has to fix in its open decisions, replacing the last sync's. */
  setDecisionProblems(orgId: string, problems: DecisionProblem[]): Promise<void>;
  markWrittenBack(rowIds: string[]): Promise<void>;
  /** Points the decision with this record id at the agent that asked; its row id, or null when it is not there. */
  /** Points the row at the agent that asked it and the chat message it asked in (card-screen.md, PR 4). */
  pointDecision(orgId: string, recordId: string, agentId: string, messageId: string): Promise<string | null>;
  /** The organisation's agents that have a slug, so a file of their own. */
  instructedAgents(orgId: string): Promise<InstructedAgent[]>;
  /** The agent's instructions from its file (`task` set, settling what was owed to the record), or its file gone (`task` kept as it was). */
  /** `was` is the text the row had when read: if an owner approved another since, nothing is written, and it answers false. */
  setInstructions(agentId: string, change: { task: string; was: string | null; inRecord: true } | { inRecord: false }): Promise<boolean>;
  /** The blob each agent's photo was last read from, by agent id (agent-photo.md). */
  photoShas(orgId: string): Promise<Map<string, string>>;
  /** An agent's photo read from its file, replacing the last. */
  setPhoto(photo: PhotoRow): Promise<void>;
  /** People's widget settings of each agent with a photo (widget-look.md), and the blob of the file the engine last wrote or adopted. */
  photoSettings(orgId: string): Promise<Map<string, KnownWidgetSettings>>;
  /** People's widget settings as the engine wrote them, or adopted them from the record, with that file's blob. */
  setPhotoSettings(agentId: string, settings: WidgetSettings, sha: string | null): Promise<void>;
  /** Its file could not be read: say why and keep the last good blocks (none when there were none). */
  failPhoto(orgId: string, agentId: string, sha: string, error: string): Promise<void>;
  /** Its file is gone from the record. */
  removePhoto(agentId: string): Promise<void>;
  /** The blob each day's panel was last read from, by `<agent id>/<day>` (agent-photo.md, «Days»). */
  photoDayShas(orgId: string): Promise<Map<string, string>>;
  /** A day's panel read from its file, replacing the last. */
  setPhotoDay(day: PhotoDayRow): Promise<void>;
  /** Its file could not be read: say why and keep the last good blocks. */
  failPhotoDay(orgId: string, agentId: string, day: string, sha: string, error: string): Promise<void>;
  /** Its file is gone from the record. */
  removePhotoDay(agentId: string, day: string): Promise<void>;
  /** The organisation's rows of `external_parties`, pending ones included. */
  externalParties(orgId: string): Promise<ExternalSyncRow[]>;
  /** What the record holds of `externos/`, into the rows. */
  applyExternal(orgId: string, plan: ExternalSyncPlan): Promise<void>;
  /** App changes now in the record: a saved row takes its path and hash, a removed one goes. */
  markExternalWritten(written: ExternalWritten[]): Promise<void>;
  /** When the record was last read, and why the last attempt failed (null when it did not). */
  syncState(orgId: string, error: string | null): Promise<void>;
}

/** An app change to `externos/` the record now has. */
export interface ExternalWritten {
  rowId: string;
  path: string;
  /** The hash of the file written; null when it was deleted. */
  hash: string | null;
  /** The row's `updated_at` when planned: a row changed again since stays pending, with the new file's hash. */
  updatedAt: string;
}

export interface RecordSyncDeps {
  store: RecordSyncStore;
  /** GitHub records: installation tokens; null when the GitHub App is not configured. */
  tokens: RepoTokens | null;
  /** Our record store; null when this environment has none. */
  forgejo: ForgejoConfig | null;
  /** The record's copy (recordFiles.ts), the memory among it; none without it. */
  files?: RecordFilesStore;
  fetch?: Fetch;
  now?: () => Date;
}

/** Whether this engine can reach the organisation's record at all. */
export const canReach = (deps: Pick<RecordSyncDeps, 'tokens' | 'forgejo'>, org: RecordOrg) =>
  org.host === 'github' ? deps.tokens !== null : deps.forgejo !== null;

/** The sync's client for the organisation's record, on whichever host keeps it. */
async function repoOf(deps: RecordSyncDeps, org: RecordOrg): Promise<RecordRepo> {
  if (org.host === 'github') {
    if (!deps.tokens) throw new Error('the GitHub record connector is not configured');
    return githubRepo(org.repo, await deps.tokens(org.installation, org.repo), deps.fetch);
  }
  if (!deps.forgejo) throw new Error('this environment has no record store');
  return forgejoRepo(deps.forgejo, org.repo, deps.fetch);
}

export class GithubError extends Error {
  constructor(
    readonly status: number,
    what: string,
  ) {
    super(`GitHub ${status} on ${what}`);
  }
}

/**
 * The few calls the sync makes on one record, whichever host keeps it: GitHub (githubRepo, an
 * organisation that brings its own repo) or our record store (forgejoRepo in forgejo.ts).
 */
export interface RecordRepo {
  /** The default branch and the commit at its head, read each time; the branch's name only the first (a client serves one request or one sync). */
  head(): Promise<{ branch: string; sha: string }>;
  /** The files directly in `dir` at `ref`; empty when the folder does not exist. */
  files(dir: string, ref: string): Promise<{ name: string; content: string }[]>;
  /** One file at `ref`, or null. */
  file(path: string, ref: string): Promise<string | null>;
  /** Every file under `dir` at `ref`, at any depth: its path inside `dir` and its blob; empty when the folder does not exist. */
  tree(dir: string, ref: string): Promise<{ path: string; sha: string }[]>;
  /**
   * Every file of the record at commit `ref`, at any depth, in one call (paged on Forgejo): its path,
   * blob and size in bytes (null when the host does not say). What the copy (recordFiles.ts) compares.
   */
  wholeTree(ref: string): Promise<{ path: string; sha: string; size: number | null }[]>;
  /** A blob's text, by the sha `tree` gave. */
  blob(sha: string): Promise<string>;
  /** A blob's bytes as they are, text or not. */
  blobBytes(sha: string): Promise<Buffer>;
  /**
   * One commit on top of `head` writing these files, or deleting those whose content is null. The commit's sha as the
   * host gives it (on Forgejo its parent may be newer than `head`), `head`'s own when there was nothing to write, or
   * null when the record moved meanwhile.
   */
  commit(head: { branch: string; sha: string }, files: RecordChange[], message: string): Promise<string | null>;
  /** The commits reachable from `ref` that touched `path`, the latest first, `max` at most: a memory file's history (memoryEdits.ts). */
  history(path: string, ref: string, max: number): Promise<RecordCommit[]>;
}

/** A commit as a file's history shows it: its sha, its message, its author's name and date. */
export interface RecordCommit {
  sha: string;
  message: string;
  author: string | null;
  date: string;
}

/** A file a commit writes, or deletes (`content` null). */
export interface RecordChange {
  path: string;
  content: string | null;
}

/** A small client for the few Git data calls the sync makes on one repo. */
export function githubRepo(repo: string, token: string, f: Fetch = fetch): RecordRepo {
  const call = async <T>(method: string, path: string, body?: unknown): Promise<T | null> => {
    const res = await f(`${GITHUB_API}/repos/${repo}${path}`, {
      method,
      headers: { ...githubHeaders(token), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 404 && method === 'GET') return null;
    if (!res.ok) throw new GithubError(res.status, `${method} ${path.split('?')[0]}`);
    return (await res.json()) as T;
  };
  const must = <T>(v: T | null, what: string): T => {
    if (v === null) throw new GithubError(404, what);
    return v;
  };
  const blobBytes = async (sha: string) => {
    const b = must(await call<{ content: string; encoding: string }>('GET', `/git/blobs/${sha}`), `blob ${sha}`);
    return Buffer.from(b.content, b.encoding === 'base64' ? 'base64' : 'utf8');
  };
  const blob = async (sha: string) => (await blobBytes(sha)).toString('utf8');
  /** A folder's tree sha, from its parent's listing; null when it does not exist. */
  const dirSha = async (dir: string, ref: string): Promise<string | null> => {
    const parts = dir.split('/').filter(Boolean);
    const name = parts.pop();
    if (!name) return null;
    const list = await call<Array<{ name: string; type: string; sha: string }>>('GET', `/contents${parts.length ? `/${parts.join('/')}` : ''}?ref=${ref}`);
    return (Array.isArray(list) ? list : []).find((e) => e.name === name && e.type === 'dir')?.sha ?? null;
  };
  let branch: string | null = null;
  return {
    /** The default branch and the commit at its head. */
    async head(): Promise<{ branch: string; sha: string }> {
      const name = (branch ??= must(await call<{ default_branch: string }>('GET', ''), repo).default_branch);
      const ref = must(await call<{ object: { sha: string } }>('GET', `/git/ref/heads/${encodeURIComponent(name)}`), 'head');
      return { branch: name, sha: ref.object.sha };
    },
    /** The files directly in `dir` at `ref`; empty when the folder does not exist. */
    async files(dir: string, ref: string): Promise<{ name: string; content: string }[]> {
      const list = (await call<Array<{ name: string; type: string; sha: string }>>('GET', `/contents/${dir}?ref=${ref}`)) ?? [];
      const files = (Array.isArray(list) ? list : []).filter((e) => e.type === 'file');
      return mapAtOnce(files, FETCH_AT_ONCE, async (e) => ({ name: e.name, content: await blob(e.sha) }));
    },
    /** One file at `ref`, or null. */
    async file(path: string, ref: string): Promise<string | null> {
      const e = await call<{ sha: string; type: string }>('GET', `/contents/${path}?ref=${ref}`);
      return e && e.type === 'file' ? blob(e.sha) : null;
    },
    async tree(dir: string, ref: string): Promise<{ path: string; sha: string }[]> {
      const sha = await dirSha(dir, ref);
      if (!sha) return [];
      const t = must(await call<{ tree: Array<{ path: string; type: string; sha: string }>; truncated: boolean }>('GET', `/git/trees/${sha}?recursive=1`), 'tree');
      if (t.truncated) throw new GithubError(413, `tree ${dir} (too many files)`);
      return t.tree.filter((e) => e.type === 'blob').map((e) => ({ path: e.path, sha: e.sha }));
    },
    async wholeTree(ref: string) {
      // A commit's sha names its tree here too. GitHub truncates past 100,000 entries or 7 MB.
      const t = must(await call<{ tree: Array<{ path: string; type: string; sha: string; size?: number }>; truncated: boolean }>('GET', `/git/trees/${ref}?recursive=1`), 'tree');
      if (t.truncated) throw new GithubError(413, 'tree (too many files)');
      return t.tree.filter((e) => e.type === 'blob').map((e) => ({ path: e.path, sha: e.sha, size: typeof e.size === 'number' ? e.size : null }));
    },
    blob,
    blobBytes,
    /** One commit on top of `head` with these files: its sha, or null when the branch moved meanwhile. */
    async commit(head: { branch: string; sha: string }, files: RecordChange[], message: string): Promise<string | null> {
      const parent = must(await call<{ tree: { sha: string } }>('GET', `/git/commits/${head.sha}`), 'commit');
      const tree = must(
        await call<{ sha: string }>('POST', '/git/trees', {
          base_tree: parent.tree.sha,
          // A null sha deletes the file from the tree.
          tree: files.map((x) => (x.content === null ? { path: x.path, mode: '100644', type: 'blob', sha: null } : { path: x.path, mode: '100644', type: 'blob', content: x.content })),
        }),
        'tree',
      );
      const commit = must(await call<{ sha: string }>('POST', '/git/commits', { message, tree: tree.sha, parents: [head.sha] }), 'commit');
      try {
        await call('PATCH', `/git/refs/heads/${encodeURIComponent(head.branch)}`, { sha: commit.sha, force: false });
        return commit.sha;
      } catch (e) {
        if (e instanceof GithubError && e.status === 422) return null; // not a fast-forward: someone pushed
        throw e;
      }
    },
    async history(path, ref, max) {
      return recordCommits(await call<ListedCommit[]>('GET', `/commits?sha=${encodeURIComponent(ref)}&path=${encodeURIComponent(path)}&per_page=${max}`));
    },
  };
}

export interface OrgSyncResult {
  org: string;
  ok: boolean;
  summary: string;
}

/**
 * Each agent's `agentes/<slug>/AGENTS.md` read into `agents.task`, the record winning: what the
 * chat and the app read without a clone. A file too long for the row is left out and named. An
 * agent whose instructions are owed to the record (`taskUnwritten`: a change an owner approved, or a start whose first
 * write failed) gets its file written from the row instead, over any file of a deleted agent of the same
 * slug, in the sync's write-back commit; reading it back on the next tick clears the debt. Returns what changed, for the tick's summary, and the files to write.
 */
export async function projectInstructions(
  store: RecordSyncStore,
  repo: RecordRepo,
  orgId: string,
  ref: string,
): Promise<{ notes: string[]; changes: RecordChange[]; agents: string[] }> {
  const notes: string[] = [];
  const changes: RecordChange[] = [];
  const agents: string[] = [];
  const read = await mapAtOnce(await store.instructedAgents(orgId), FETCH_AT_ONCE, async (a) => {
    const path = agentInstructionsPath(a.slug);
    return { a, path, file: await repo.file(path, ref) };
  });
  for (const { a, path, file } of read) {
    if (a.taskUnwritten && a.task !== null && file !== a.task) {
      // The row wins until its file is written: a file already there is an agent's of the same slug, deleted before.
      changes.push({ path, content: a.task });
      agents.push(a.slug);
    } else if (file === null) {
      if (a.taskInRecord) {
        await store.setInstructions(a.id, { inRecord: false });
        notes.push(`${a.slug}: instructions file gone, keeps its last`);
      }
    } else if (file.length > MAX_INSTRUCTIONS) {
      notes.push(`${a.slug}: instructions over ${MAX_INSTRUCTIONS} characters, not read`);
    } else if (file !== a.task || !a.taskInRecord || a.taskUnwritten) {
      // Also when only the debt is left to clear: kept, it would write the row over the record's next edit.
      if (await store.setInstructions(a.id, { task: file, was: a.task, inRecord: true })) notes.push(`${a.slug}: instructions from the record`);
    }
  }
  return { notes, changes, agents };
}

/** Where the agents' folders are in a record: `agentes/<slug>/`. */
const AGENTS_DIR = 'agentes';

/**
 * Each agent's `agentes/<slug>/foto.yaml` into `agent_photos` (agent-photo.md): read again only when
 * its blob changed, a file that can't be read leaving the last good photo with why, a file gone
 * removing it. Never throws: a photo is never worth failing the organisation's sync for, so a
 * failure is one line of the tick's summary. Returns what changed.
 */
export async function projectPhotos(store: RecordSyncStore, repo: RecordRepo, orgId: string, ref: string, now: Date): Promise<string[]> {
  try {
    const agents = await store.instructedAgents(orgId);
    if (!agents.length) return [];
    const blobs = new Map((await repo.tree(AGENTS_DIR, ref)).map((f) => [f.path, f.sha]));
    const known = await store.photoShas(orgId);
    const notes: string[] = [];
    for (const a of agents) {
      const sha = blobs.get(`${a.slug}/${AGENT_PHOTO_FILE}`);
      if (!sha) {
        if (known.has(a.id)) {
          await store.removePhoto(a.id);
          notes.push(`${a.slug}: photo gone`);
        }
        continue;
      }
      if (known.get(a.id) === sha) continue;
      const raw = await repo.file(`${AGENTS_DIR}/${a.slug}/${AGENT_PHOTO_FILE}`, ref);
      if (raw === null) continue; // moved between the tree and the read: the next tick sees it
      try {
        const photo = readPhoto(raw);
        await store.setPhoto({ orgId, agentId: a.id, blocks: photo.blocks, proposal: photo.proposal, archived: photo.archived, skipped: photo.skipped, sha, updatedAt: photo.updatedAt ?? now.toISOString() });
        notes.push(`${a.slug}: photo, ${photo.blocks.length} blocks${photo.skipped.length ? `, ${photo.skipped.length} skipped` : ''}`);
      } catch (e) {
        const why = (e instanceof Error ? e.message : String(e)).slice(0, 500);
        await store.failPhoto(orgId, a.id, sha, why);
        notes.push(`${a.slug}: photo not read (${why})`);
      }
    }
    notes.push(...(await projectPhotoDays(store, repo, orgId, ref, agents, blobs, now)));
    notes.push(...(await guardWidgetSettings(store, repo, orgId, ref, agents, blobs)));
    return notes;
  } catch (e) {
    return [`photos not read: ${e instanceof Error ? e.message : String(e)}`];
  }
}

/** Each agent's `agentes/<slug>/dias/*.yaml` into `agent_photo_days`, its newest MAX_PHOTO_DAYS, as its photo is. */
async function projectPhotoDays(store: RecordSyncStore, repo: RecordRepo, orgId: string, ref: string, agents: InstructedAgent[], blobs: Map<string, string>, now: Date): Promise<string[]> {
  const known = await store.photoDayShas(orgId);
  const idOf = new Map(agents.map((a) => [a.slug, a.id]));
  const files = new Map<string, { slug: string; id: string; day: string; sha: string }[]>();
  for (const [path, sha] of blobs) {
    const at = photoDayOf(path);
    const id = at && idOf.get(at.slug);
    if (at && id) files.set(id, [...(files.get(id) ?? []), { ...at, id, sha }]);
  }
  const kept = [...files.values()].flatMap((days) => days.sort((a, b) => b.day.localeCompare(a.day)).slice(0, MAX_PHOTO_DAYS));
  const notes: string[] = [];
  for (const f of kept) {
    if (known.get(`${f.id}/${f.day}`) === f.sha) continue;
    const raw = await repo.file(photoDayPath(f.slug, f.day), ref);
    if (raw === null) continue;
    try {
      const read = readPhoto(raw);
      await store.setPhotoDay({ orgId, agentId: f.id, day: f.day, blocks: read.blocks, skipped: read.skipped, sha: f.sha, updatedAt: read.updatedAt ?? now.toISOString() });
      notes.push(`${f.slug}: day ${f.day}, ${read.blocks.length} blocks${read.skipped.length ? `, ${read.skipped.length} skipped` : ''}`);
    } catch (e) {
      const why = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      await store.failPhotoDay(orgId, f.id, f.day, f.sha, why);
      notes.push(`${f.slug}: day ${f.day} not read (${why})`);
    }
  }
  const there = new Set(kept.map((f) => `${f.id}/${f.day}`));
  for (const key of known.keys()) {
    if (there.has(key)) continue;
    const cut = key.lastIndexOf('/');
    await store.removePhotoDay(key.slice(0, cut), key.slice(cut + 1));
    notes.push(`day ${key.slice(cut + 1)} gone`);
  }
  return notes;
}

/**
 * People's widget settings, `agentes/<slug>/foto-ajustes.yaml` (widget-look.md): only the engine writes the file, so a
 * version it didn't write (an agent's push; on a record on GitHub no hook stops one) is put back, committed and
 * projected. A file the engine never saw (no blob kept) is adopted. Only for agents with a photo: the settings live on
 * its row. `blobs` is the tree of `agentes/` at the ref being synced.
 */
async function guardWidgetSettings(store: RecordSyncStore, repo: RecordRepo, orgId: string, ref: string, agents: InstructedAgent[], blobs: Map<string, string>): Promise<string[]> {
  const known = await store.photoSettings(orgId);
  const notes: string[] = [];
  for (const a of agents) {
    const row = known.get(a.id);
    if (!row) continue;
    const path = widgetSettingsPath(a.slug);
    const blob = blobs.get(`${a.slug}/${WIDGET_SETTINGS_FILE}`) ?? null;
    if (blob === row.sha) continue;
    if (row.sha === null) {
      const raw = await repo.file(path, ref);
      if (raw === null) continue;
      await store.setPhotoSettings(a.id, readWidgetSettings(raw), gitBlobSha(raw));
      notes.push(`${a.slug}: widget settings adopted`);
      continue;
    }
    const content = writeWidgetSettings(row.settings);
    const head = await repo.head();
    // The record moved under us: the next tick sees it again.
    if (!(await repo.commit(head, [{ path, content }], `foto: Ghostaff restaura los ajustes de los widgets (${a.slug})`))) continue;
    await store.setPhotoSettings(a.id, row.settings, gitBlobSha(content));
    notes.push(`${a.slug}: widget settings put back`);
  }
  return notes;
}

const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

/**
 * The organisation's `externos/` with its `external_parties` rows, both ways (external-parties.md):
 * the record's files into the rows, then the app's changes in one commit on the head it reads now
 * (the decisions' write-back may have moved it). Returns what happened, for the tick's summary.
 */
export async function syncExternals(store: RecordSyncStore, repo: RecordRepo, orgId: string, now: Date): Promise<string[]> {
  const head = await repo.head();
  const files = (await repo.files(EXTERNAL_DIR, head.sha))
    .filter((f) => isExternalFile(f.name))
    .map((f) => ({ path: `${EXTERNAL_DIR}/${f.name}`, content: f.content, hash: sha256(f.content) }));
  const plan = planExternalSync({ orgId, files, rows: await store.externalParties(orgId), now });
  await store.applyExternal(orgId, plan);
  if (!plan.writes.length) return describeExternalSync(plan, 0);
  const names = plan.writes.map((w) => w.path.slice(EXTERNAL_DIR.length + 1, -3)).join(', ');
  if (!(await repo.commit(head, plan.writes.map(({ path, content }) => ({ path, content })), `externos: cambios desde Ghostaff (${names})`))) {
    return [...describeExternalSync(plan, 0), 'externos: write-back waits: the record moved'];
  }
  await store.markExternalWritten(plan.writes.map((w) => ({ rowId: w.rowId, path: w.path, hash: w.content === null ? null : sha256(w.content), updatedAt: w.updatedAt })));
  return describeExternalSync(plan, plan.writes.length);
}

/** Syncs one organisation's decisions with its record. Never throws: a failure is recorded on the organisation. */
export async function syncOrg(deps: RecordSyncDeps, org: RecordOrg): Promise<OrgSyncResult> {
  const now = deps.now?.() ?? new Date();
  try {
    const gh = await repoOf(deps, org);
    const head = await gh.head();
    const raw = await gh.files(DECISIONS_DIR, head.sha);
    const files: RecordFile[] = raw.flatMap((x) => {
      const id = recordIdFromPath(x.name);
      return id ? [{ id, yaml: x.content }] : [];
    });
    const agents = await deps.store.agents(org.id);
    const plan = planSync({ orgId: org.id, files, existing: await deps.store.decisions(org.id), agents, commit: head.sha, now });
    await deps.store.apply(plan);
    const owed = await projectInstructions(deps.store, gh, org.id, head.sha);
    const instructions = owed.notes;
    // What the agents have to fix: a failure costs the telling, never the decisions' write-back below it.
    await deps.store.setDecisionProblems(org.id, plan.problems).catch((e: unknown) => {
      log.error('engine.sync.decision_problems.failed', { org: org.slug, error: e });
      instructions.push(`decision problems: not kept (${e instanceof Error ? e.message : String(e)})`);
    });
    // The record's copy, the memory the chat reads among it (recordFiles.ts), on whichever host keeps the record.
    // A failure costs the copy, never the decisions' write-back below it, as with the photos.
    if (deps.files) {
      instructions.push(
        ...(await projectRecord(deps.files, gh, org.id, head.sha).catch((e: unknown) => {
          log.error('engine.sync.record.project.failed', { org: org.slug, error: e });
          return [`record: not copied (${e instanceof Error ? e.message : String(e)})`];
        })),
      );
    }
    instructions.push(...(await projectPhotos(deps.store, gh, org.id, head.sha, now)));
    const trays = await projectTrays(deps.store, gh, org.id, head.sha);
    instructions.push(...trays.notes);
    const collections = await projectCollections(deps.store, gh, org.id, head.sha);
    instructions.push(...collections.notes);
    // The plan (plan.ts): a failure costs its projection, never the write-back below it.
    instructions.push(
      ...(await projectPlan(deps.store, gh, org.id, head.sha).catch((e: unknown) => {
        log.error('engine.sync.plan.failed', { org: org.slug, error: e });
        return [`plan: not read (${e instanceof Error ? e.message : String(e)})`];
      })),
    );

    // What people did in the app, decisions' and trays' answers and collections' moves, in one commit on the head read above.
    const written: string[] = [];
    let waits: string | null = null;
    const changed: RecordChange[] = [];
    const ids: string[] = [];
    if (plan.writeBacks.length) {
      const byId = new Map(files.map((x) => [x.id, x.yaml]));
      let csv = await gh.file(HISTORY_PATH, head.sha);
      for (const w of plan.writeBacks) {
        const yaml = byId.get(w.recordId);
        if (yaml === undefined) continue;
        changed.push({ path: `${DECISIONS_DIR}/${w.recordId}.yaml`, content: writeAnswer(yaml, w.recordId, w.answer) });
        csv = appendHistoryRow(csv, historyRow(readDecision(w.recordId, yaml), w.answer));
        ids.push(w.recordId);
      }
      if (changed.length) changed.push({ path: HISTORY_PATH, content: csv ?? '' });
    }
    if (changed.length || trays.changes.length || collections.changes.length || owed.changes.length) {
      const message = [
        ids.length ? `por-decidir: respuestas desde Ghostaff (${ids.join(', ')})` : null,
        owed.changes.length ? `agentes: instrucciones de ${owed.agents.join(', ')}` : null,
        trays.changes.length ? `bandejas: respuestas desde Ghostaff (${trays.trays.join(', ')})` : null,
        collections.changes.length ? `colecciones: movimientos desde Ghostaff (${collections.collections.join(', ')})` : null,
      ]
        .filter(Boolean)
        .join('\n\n');
      if (await gh.commit(head, [...changed, ...trays.changes, ...collections.changes, ...owed.changes], message)) {
        written.push(...ids);
        // Read back into the row, which clears the debt, on the next tick.
        if (owed.agents.length) instructions.push(`instructions written to the record: ${owed.agents.join(', ')}`);
        if (ids.length) await deps.store.markWrittenBack(plan.writeBacks.filter((w) => written.includes(w.recordId)).map((w) => w.rowId));
        if (trays.written.length) {
          await deps.store.markTrayWrittenBack(trays.written);
          instructions.push(`${trays.written.length} tray answers written back: ${trays.trays.join(', ')}`);
        }
        if (collections.written.length) {
          await deps.store.markCollectionWrittenBack(collections.written);
          instructions.push(`${collections.written.length} collection moves written back: ${collections.collections.join(', ')}`);
        }
      } else {
        waits = 'write-back waits: the record moved';
      }
    }
    const externals = await syncExternals(deps.store, gh, org.id, now);
    await deps.store.syncState(org.id, null);
    const summary = [describeSync(org.slug, plan, written), waits, ...instructions, ...externals].filter((x): x is string => !!x).join('\n');
    return { org: org.slug, ok: true, summary };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await deps.store.syncState(org.id, msg.slice(0, 500)).catch(() => {});
    return { org: org.slug, ok: false, summary: `${org.slug}: ${msg}` };
  }
}

/**
 * An agent's new decision (decisionAsks.ts): `por-decidir/<id>.yaml` committed on the record's head
 * with a free id from `base`, then the organisation synced so the row is there at once, pointed at
 * the agent. Null when the organisation has no record this engine reaches. Throws when the record
 * keeps moving under it.
 */
export async function openDecision(
  deps: RecordSyncDeps,
  a: { orgId: string; agentId: string; messageId: string; base: string; decision: (id: string) => string },
): Promise<{ decisionId: string; recordId: string } | null> {
  const org = await deps.store.orgWithRecord(a.orgId);
  if (!org || !canReach(deps, org)) return null;
  const repo = await repoOf(deps, org);
  for (let attempt = 0; attempt < 3; attempt++) {
    const head = await repo.head();
    let id = a.base;
    for (let n = 2; (await repo.file(`${DECISIONS_DIR}/${id}.yaml`, head.sha)) !== null; n++) {
      if (n > 20) throw new Error(`no free decision id for ${a.base}`);
      id = `${a.base}-${n}`;
    }
    const yaml = a.decision(id);
    if (!(await repo.commit(head, [{ path: `${DECISIONS_DIR}/${id}.yaml`, content: yaml }], `por-decidir: ${id} (desde el chat)`))) continue;
    const synced = await syncOrg(deps, org);
    if (!synced.ok) throw new Error(synced.summary);
    const decisionId = await deps.store.pointDecision(org.id, id, a.agentId, a.messageId);
    if (!decisionId) throw new Error(`${id} did not reach the database`);
    return { decisionId, recordId: id };
  }
  throw new Error('the record kept moving; try again');
}

/**
 * Takes a decision's file out of the organisation's record and syncs, which closes its row: an agent withdrawing what it
 * asked (`retirar_decision`, card-screen.md, PR 3). False when the organisation has no record this engine reaches.
 * Throws when the record keeps moving under it.
 */
export async function removeDecisionFile(deps: RecordSyncDeps, a: { orgId: string; path: string; why: string }): Promise<boolean> {
  const org = await deps.store.orgWithRecord(a.orgId);
  if (!org || !canReach(deps, org)) return false;
  const repo = await repoOf(deps, org);
  for (let attempt = 0; attempt < 3; attempt++) {
    const head = await repo.head();
    if ((await repo.file(a.path, head.sha)) === null) break;
    if (await repo.commit(head, [{ path: a.path, content: null }], `${a.path}: retirada (${a.why.slice(0, 120)})`)) break;
    if (attempt === 2) throw new Error('the record kept moving; try again');
  }
  const synced = await syncOrg(deps, org);
  if (!synced.ok) throw new Error(synced.summary);
  return true;
}

/** The organisation's record wherever it is (our record store or GitHub), when this engine reaches it: where a person's answer to a photo's proposal goes, and the memory the chat reads and writes. */
export async function recordRepoOf(deps: RecordSyncDeps, orgId: string): Promise<RecordRepo | null> {
  const org = await deps.store.orgWithRecord(orgId);
  return org && canReach(deps, org) ? repoOf(deps, org) : null;
}

/** What the chat's memory tools need from the record (memory.ts): the record on whichever host keeps it. */
export function chatMemory(deps: RecordSyncDeps, store: MemoryStore, memberName: MemoryDeps['memberName']): MemoryDeps {
  return { store, repoFor: (orgId) => recordRepoOf(deps, orgId), memberName };
}

/** How many organisations sync at once: each reads up to FETCH_AT_ONCE files, and holds its record's changes in memory. */
const ORGS_AT_ONCE = 3;

/** Every organisation with a record this engine can reach, a few at once; the results in the store's order. */
export async function syncAll(deps: RecordSyncDeps): Promise<OrgSyncResult[]> {
  const orgs = (await deps.store.orgsWithRecord()).filter((org) => canReach(deps, org));
  return mapAtOnce(orgs, ORGS_AT_ONCE, (org) => syncOrg(deps, org));
}

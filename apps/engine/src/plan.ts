// The organisation's plan (docs/decisions/roadmap.md, PR 1): its record's `plan/hitos/<id>.yaml` and
// `plan/tareas/<id>.yaml` projected into `plan_milestones` and `plan_tasks` on every sync (projectPlan,
// from syncOrg), and every change to them made here: a person's from the app (the routes in app.ts) and an
// agent's (PR 3's tools). No agent pushes into `plan/` (recordHook.ts): each change is read, changed and
// committed on the record's head, signed with who made it, three tries when the record moves, and then
// projected at once, so whoever asked sees it on return.

import {
  isPlanDay,
  isPlanMonth,
  isPlanState,
  type NewPlanMilestone,
  type NewPlanTask,
  type Plan,
  PLAN_LIMITS,
  type PlanMilestonePatch,
  type PlanOrigin,
  type PlanOwnerInput,
  type PlanProposalAccept,
  type PlanProposalAnswer,
  type PlanState,
  type PlanTaskPatch,
  type PlanTaskSource,
  type TrelloImportResult,
} from '@ghostaff/shared';
import {
  ESTADO_WORDS,
  madridMinute,
  PLAN_DIR,
  planFileOf,
  type PlanFileKind,
  planFilePath,
  type PlanFileOwner,
  PLAN_ID,
  planIdFor,
  type PlanMilestoneFileChange,
  type PlanTaskFileChange,
  readPlanMilestone,
  readPlanTask,
  type ReadPlanMilestone,
  type ReadPlanTask,
  readTrelloExport,
  type SyncAgent,
  writePlanMilestone,
  writePlanTask,
} from '@ghostaff/shared/record';
import { log } from './log';
import { gitBlobSha } from './memory';
import { findDuplicate } from './planDuplicates';
import type { RecordChange, RecordRepo, RecordSyncStore } from './recordSync';

// ---------------------------------------------------------------------------------------------------
// The store and the projection

/** A row as the sync compares it with its file. */
export interface StoredPlanFile {
  recordId: string;
  sha: string;
}

/** A task's row: its file's blob, who the file names and who that was resolved to, its milestone and Trello card. */
export interface StoredPlanTask extends StoredPlanFile {
  owner: PlanFileOwner | null;
  agentId: string | null;
  personId: string | null;
  milestone: string | null;
  /** The Trello card it was imported from. */
  card: string | null;
  /** The code repo's plan it mirrors (codePlanMirror.ts). */
  source: PlanTaskSource | null;
}

/** A member as a task names them: by their display name. */
export interface PlanMember {
  userId: string;
  name: string;
}

export interface PlanMilestoneRow extends ReadPlanMilestone {
  recordId: string;
  sha: string;
}

export interface PlanTaskRow extends ReadPlanTask {
  recordId: string;
  sha: string;
  agentId: string | null;
  personId: string | null;
}

/** What one projection writes: the files read again, the owners resolved anew, the rows whose file went. */
export interface PlanProjection {
  milestones: PlanMilestoneRow[];
  tasks: PlanTaskRow[];
  /** Tasks whose file didn't change but whose agent or member did (one joined, one left, a slug given). */
  owners: Array<{ recordId: string; agentId: string | null; personId: string | null }>;
  goneMilestones: string[];
  goneTasks: string[];
}

/** The database as the plan needs it (service role). */
export interface PlanStore {
  planFiles(orgId: string): Promise<{ milestones: StoredPlanFile[]; tasks: StoredPlanTask[] }>;
  planMembers(orgId: string): Promise<PlanMember[]>;
  /** Deletes the rows whose file went, then upserts by record id, keeping `agent_told_at` (the database clears it when a task's agent changes). */
  applyPlan(orgId: string, projection: PlanProjection): Promise<void>;
}

type Store = PlanStore & Pick<RecordSyncStore, 'agents'>;

/** A name as two people may write it: accents, case and spaces aside. */
export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** Who a file's `quien` is: the agent with that folder, the one member with that name (none when two share it). */
function ownerResolver(agents: SyncAgent[], members: PlanMember[]) {
  const bySlug = new Map(agents.flatMap((a) => (a.slug ? [[a.slug, a.id] as const] : [])));
  const byName = new Map<string, string | null>();
  for (const m of members) {
    const key = fold(m.name);
    byName.set(key, byName.has(key) ? null : m.userId);
  }
  return (o: PlanFileOwner | null) => ({
    agentId: o?.kind === 'agent' ? (bySlug.get(o.slug) ?? null) : null,
    personId: o?.kind === 'person' ? (byName.get(fold(o.name)) ?? null) : null,
  });
}

const why = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/** A task file read in this projection, before `oncePerPlan` keeps one per plan of a repo. */
interface ReadTaskFile {
  path: string;
  row: PlanTaskRow;
}

const sourceKey = (s: PlanTaskSource) => `${s.repo}\n${s.plan}`;

/**
 * One task per plan of a repo, as `plan_tasks_source_plan_once` holds it, so that no write of the projection is
 * refused (a rename, `git mv`, or a second file naming the same `fuente`). A row that mirrors a plan keeps it while
 * its file is there, until its own file says otherwise (a plan it lets go is free from the next projection on); of
 * files new to a plan, the lowest id takes it. The others are named and not read, like any file that can't be:
 * whatever row they had stays as it was. Returns the tasks to write, in the order they were read.
 */
function oncePerPlan(read: ReadTaskFile[], stored: StoredPlanTask[], kept: ReadonlySet<string>, notes: string[]): PlanTaskRow[] {
  const holder = new Map<string, string>();
  for (const t of stored) if (t.source && kept.has(t.recordId)) holder.set(sourceKey(t.source), t.recordId);
  const taker = new Map<string, string>();
  for (const { row } of [...read].sort((a, b) => (a.row.recordId < b.row.recordId ? -1 : 1))) {
    if (!row.source) continue;
    const key = sourceKey(row.source);
    if (!taker.has(key) && (holder.get(key) ?? row.recordId) === row.recordId) taker.set(key, row.recordId);
  }
  return read.flatMap(({ path, row }) => {
    if (!row.source || taker.get(sourceKey(row.source)) === row.recordId) return [row];
    notes.push(`${PLAN_DIR}/${path}: not read (another task mirrors ${row.source.repo} ${row.source.plan})`);
    return [];
  });
}

/**
 * Projects the plan's files at `ref` into the database: a file read again only when its blob changed, a
 * file that can't be read skipped and named (its row, if it had one, stays as it was), a row whose file
 * went removed, and one task per plan of a repo (`oncePerPlan`). Returns what it did, for the sync's summary.
 * `texts` are files the caller has already, by blob (a write's own): any other is downloaded.
 * Throws when the record or the database fails: syncOrg records that as a line, and a write logs it.
 */
export async function projectPlan(store: Store, repo: RecordRepo, orgId: string, ref: string, texts: ReadonlyMap<string, string> = new Map()): Promise<string[]> {
  const [files, stored] = await Promise.all([repo.tree(PLAN_DIR, ref), store.planFiles(orgId)]);
  if (!files.length && !stored.milestones.length && !stored.tasks.length) return [];
  const [agents, members] = await Promise.all([store.agents(orgId), store.planMembers(orgId)]);
  const resolve = ownerResolver(agents, members);
  const known = {
    milestone: new Map<string, StoredPlanFile>(stored.milestones.map((m) => [m.recordId, m])),
    task: new Map<string, StoredPlanFile>(stored.tasks.map((t) => [t.recordId, t])),
  };
  const tasks = new Map(stored.tasks.map((t) => [t.recordId, t]));
  const seen = { milestone: new Set<string>(), task: new Set<string>() };
  const p: PlanProjection = { milestones: [], tasks: [], owners: [], goneMilestones: [], goneTasks: [] };
  const notes: string[] = [];
  const read: ReadTaskFile[] = [];
  for (const f of files) {
    const what = planFileOf(f.path);
    if (!what) continue;
    if (!what.id) {
      notes.push(`${PLAN_DIR}/${f.path}: not read (its name is no id: lower case, digits and dashes)`);
      continue;
    }
    const id = what.id;
    seen[what.kind].add(id);
    if (known[what.kind].get(id)?.sha === f.sha) {
      const t = what.kind === 'task' ? tasks.get(id) : undefined;
      if (t) {
        const now = resolve(t.owner);
        if (now.agentId !== t.agentId || now.personId !== t.personId) p.owners.push({ recordId: id, ...now });
      }
      continue;
    }
    const raw = texts.get(f.sha) ?? (await repo.blob(f.sha));
    try {
      if (what.kind === 'milestone') p.milestones.push({ recordId: id, sha: f.sha, ...readPlanMilestone(raw) });
      else {
        const t = readPlanTask(raw);
        read.push({ path: f.path, row: { recordId: id, sha: f.sha, ...t, ...resolve(t.owner) } });
      }
    } catch (e) {
      notes.push(`${PLAN_DIR}/${f.path}: not read (${why(e)})`);
    }
  }
  p.tasks = oncePerPlan(read, stored.tasks, seen.task, notes);
  p.goneMilestones = [...known.milestone.keys()].filter((id) => !seen.milestone.has(id));
  p.goneTasks = [...known.task.keys()].filter((id) => !seen.task.has(id));
  const gone = p.goneMilestones.length + p.goneTasks.length;
  if (p.milestones.length || p.tasks.length || p.owners.length || gone) {
    await store.applyPlan(orgId, p);
    notes.unshift(`plan: ${p.milestones.length} milestones and ${p.tasks.length} tasks read, ${gone} gone${p.owners.length ? `, ${p.owners.length} owners resolved again` : ''}`);
  }
  return notes;
}

// ---------------------------------------------------------------------------------------------------
// Writing: read, change and commit on the head, then project

export interface PlanDeps {
  store: Store;
  now?: () => Date;
}

/** The plan for the agents: the writes, and the rows the app reads (listPlan), which proposals are checked against. */
export interface AgentPlanDeps extends PlanDeps {
  read(orgId: string): Promise<Plan>;
}

/** Who changes the plan, by the name its commit is signed with. */
export interface PlanAuthor {
  orgId: string;
  name: string;
}

/** A member, from the app. Giving a task to an agent takes being able to talk to it (roadmap.md, «A task given to an agent»). */
export interface PersonAuthor extends PlanAuthor {
  userId: string;
  mayGive(agentId: string): Promise<boolean>;
}

/** An agent, through its tools (PR 3). */
export interface AgentAuthor extends PlanAuthor {
  agentId: string;
  /** Its folder: what a task's `quien.agente` names. */
  slug: string;
}

/** A change that can't be made, in Spanish: the app shows it, an agent reads it. */
export class PlanRefusal extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const MOVED = 'El registro ha cambiado mientras guardaba; inténtalo otra vez.';

/** The plan's files at one head, and the changes made to them in this write. */
export class PlanAt {
  private listed: Promise<Record<PlanFileKind, Map<string, string>>> | null = null;
  private readonly changed = new Map<string, string | null>();

  constructor(
    private readonly repo: RecordRepo,
    readonly sha: string,
  ) {}

  /** Each file's blob at this head, by id, before this write's changes. */
  async blobs(kind: PlanFileKind): Promise<ReadonlyMap<string, string>> {
    this.listed ??= this.repo.tree(PLAN_DIR, this.sha).then((files) => {
      const out: Record<PlanFileKind, Map<string, string>> = { milestone: new Map(), task: new Map() };
      for (const f of files) {
        const what = planFileOf(f.path);
        if (what?.id) out[what.kind].set(what.id, f.sha);
      }
      return out;
    });
    return (await this.listed)[kind];
  }

  /** The ids there are now, with this write's changes. */
  async ids(kind: PlanFileKind): Promise<Set<string>> {
    const ids = new Set((await this.blobs(kind)).keys());
    for (const [path, content] of this.changed) {
      const what = planFileOf(path.slice(PLAN_DIR.length + 1));
      if (what?.kind !== kind || !what.id) continue;
      if (content === null) ids.delete(what.id);
      else ids.add(what.id);
    }
    return ids;
  }

  async file(kind: PlanFileKind, id: string): Promise<string | null> {
    const path = planFilePath(kind, id);
    return this.changed.has(path) ? this.changed.get(path)! : this.repo.file(path, this.sha);
  }

  put(kind: PlanFileKind, id: string, content: string | null) {
    this.changed.set(planFilePath(kind, id), content);
  }

  /** The ids this write changed so far, deleted ones included. */
  changedIds(kind: PlanFileKind): string[] {
    return [...this.changed.keys()].flatMap((path) => {
      const what = planFileOf(path.slice(PLAN_DIR.length + 1));
      return what?.kind === kind && what.id ? [what.id] : [];
    });
  }

  changes(): RecordChange[] {
    return [...this.changed].map(([path, content]) => ({ path, content }));
  }
}

/**
 * Projects the plan after a write, from its commit's sha and with the texts it wrote, again while the head
 * moved under the projection: another write's projection of a newer head may have run in between,
 * and the last word must be the newest head's. The
 * record has the change: a failure here is logged, not returned (a retried create would write it twice),
 * and the push's sync shows it.
 */
async function reproject(deps: PlanDeps, repo: RecordRepo, orgId: string, committed: string, changes: RecordChange[]): Promise<void> {
  try {
    const texts = new Map(changes.flatMap(({ content }) => (content === null ? [] : [[gitBlobSha(content), content] as const])));
    let head = committed;
    for (let round = 0; round < 3; round++) {
      const notes = await projectPlan(deps.store, repo, orgId, head, texts);
      const skipped = notes.filter((n) => n.includes('not read'));
      if (skipped.length) log.warn('engine.plan.project.skipped', { orgId, skipped });
      const now = (await repo.head()).sha;
      if (now === head) return;
      head = now;
    }
  } catch (e) {
    log.error('engine.plan.project.failed', { orgId, error: e });
  }
}

/**
 * One change to the plan: `work` reads what it needs at the head and puts what it changes, then it is
 * committed with the message `work` gives. Again on the new head when the record moved, three times at
 * most; then projected at once. Nothing is committed when `work` changed nothing. Our record store
 * refuses a commit only when a file it writes changed meanwhile, so what `work` checked in other files
 * (that a milestone exists) can be stale by then: harmless, since a milestone that is gone reads as none.
 */
export async function commitPlan<T>(deps: PlanDeps, repo: RecordRepo, orgId: string, work: (at: PlanAt) => Promise<{ message: string; result: T }>): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const head = await repo.head();
    const at = new PlanAt(repo, head.sha);
    const { message, result } = await work(at);
    const changes = at.changes();
    if (!changes.length) return result;
    const committed = await repo.commit(head, changes, message);
    if (committed) {
      log.info('engine.plan.commit.ok', { orgId, files: changes.length });
      await reproject(deps, repo, orgId, committed, changes);
      return result;
    }
  }
  throw new PlanRefusal(409, 'record_moved', MOVED);
}

/** A read started before it is needed, beside the record's head: whoever awaits it gets its failure, and nobody need. */
function begun<T>(read: Promise<T>): Promise<T> {
  read.catch(() => {});
  return read;
}

/** Today in Madrid, the day a task is created or done. */
export const today = (deps: PlanDeps) => madridMinute(deps.now?.() ?? new Date()).slice(0, 10);

/** A file's text with this change, or the reason it can't be written, as a refusal. */
function written(what: string, write: () => string): string {
  try {
    return write();
  } catch (e) {
    throw new PlanRefusal(400, 'invalid', `${what}: ${why(e)}`);
  }
}

/** An id given to a write, checked before it names a file: the routes check theirs, an agent's tool may not. */
function planId(id: string, kind: PlanFileKind): string {
  if (!PLAN_ID.test(id)) throw new PlanRefusal(400, 'bad_id', `«${id.slice(0, 80)}» no es el id de ${kind === 'task' ? 'una tarea' : 'un hito'}.`);
  return id;
}

/** How a writer signs `por` and `propone`: their name, cut to the plan's limit. */
const signer = (author: PlanAuthor) => author.name.slice(0, PLAN_LIMITS.name).trim();

/** One line, its runs of spaces and line breaks made one space: a title, as a commit's message quotes it. */
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Puts the file only when it reads differently: a change to what it already says commits nothing. */
function putChanged<T>(at: PlanAt, kind: PlanFileKind, id: string, raw: string, next: string, read: (raw: string) => T): boolean {
  if (JSON.stringify(read(raw)) === JSON.stringify(read(next))) return false;
  at.put(kind, id, next);
  return true;
}

async function taskAt(at: PlanAt, id: string): Promise<{ raw: string; task: ReadPlanTask }> {
  const raw = await at.file('task', id);
  if (raw === null) throw new PlanRefusal(404, 'not_found', `La tarea «${id}» ya no está en el plan.`);
  try {
    return { raw, task: readPlanTask(raw) };
  } catch (e) {
    throw new PlanRefusal(409, 'unreadable', `No puedo leer ${planFilePath('task', id)}: ${why(e)}`);
  }
}

async function milestoneAt(at: PlanAt, id: string): Promise<{ raw: string; milestone: ReadPlanMilestone }> {
  const raw = await at.file('milestone', id);
  if (raw === null) throw new PlanRefusal(404, 'no_milestone', `El hito «${id}» no está en el plan.`);
  try {
    return { raw, milestone: readPlanMilestone(raw) };
  } catch (e) {
    throw new PlanRefusal(409, 'unreadable', `No puedo leer ${planFilePath('milestone', id)}: ${why(e)}`);
  }
}

/** «A», «B» y «C»; past three, how many. */
function titles(list: string[], many: string): string {
  if (list.length > 3) return `${list.length} ${many}`;
  const q = list.map((t) => `«${t}»`);
  return q.length > 1 ? `${q.slice(0, -1).join(', ')} y ${q.at(-1)}` : (q[0] ?? '');
}

/** An owner the app gave, as the file names them, with who to name in the commit and the agent to check. */
interface ResolvedOwner {
  file: PlanFileOwner;
  label: string;
  agentId: string | null;
}

async function resolveOwner(deps: PlanDeps, orgId: string, input: PlanOwnerInput): Promise<ResolvedOwner> {
  if (input.kind === 'agent') {
    const agent = (await deps.store.agents(orgId)).find((a) => a.id === input.agentId);
    if (!agent) throw new PlanRefusal(404, 'no_agent', 'Ese agente no es de esta organización.');
    if (!agent.slug) throw new PlanRefusal(409, 'agent_without_folder', `${agent.name} aún no tiene carpeta en el registro: no puede llevar tareas.`);
    return { file: { kind: 'agent', slug: agent.slug }, label: agent.name, agentId: agent.id };
  }
  const member = (await deps.store.planMembers(orgId)).find((m) => m.userId === input.userId);
  if (!member) throw new PlanRefusal(404, 'no_member', 'Esa persona no es de esta organización.');
  return { file: { kind: 'person', name: member.name }, label: member.name, agentId: null };
}

const sameOwner = (a: PlanFileOwner | null, b: PlanFileOwner | null) =>
  a === null || b === null ? a === b : a.kind === b.kind && (a.kind === 'agent' ? a.slug === (b as typeof a).slug : fold(a.name) === fold((b as typeof a).name));

/** A person gives a task to an agent only if they may talk to it; the agent a file already names needs no check. */
async function mayGive(author: PersonAuthor, before: PlanFileOwner | null, owner: ResolvedOwner | null) {
  if (!owner?.agentId || sameOwner(before, owner.file)) return;
  if (!(await author.mayGive(owner.agentId))) throw new PlanRefusal(403, 'not_allowed', `No puedes darle tareas a ${owner.label}: no puedes hablar con ese agente.`);
}

/**
 * A task's new state, with `hecha` set the day it is done and taken away when it is not. The day is today
 * unless the change names the day it was done («Deshacer» putting a task back in Hechas).
 */
function stateChange(before: ReadPlanTask, state: PlanState | undefined, day: string, doneOn?: string): PlanTaskFileChange {
  if (state === undefined || state === before.state) return {};
  return { state, done: state === 'done' ? (doneOn ?? day) : null };
}

const ownerWords = (o: ResolvedOwner | null) => (o ? ` para ${o.label}` : '');

/**
 * A task an agent holds is part of what it reads: changing or deleting it takes being able to talk to
 * that agent, as writing to it does. A task naming no agent of the organisation needs no check.
 */
async function mayTouch(author: PersonAuthor, agents: SyncAgent[], task: ReadPlanTask) {
  const owner = task.owner;
  if (owner?.kind !== 'agent') return;
  const agent = agents.find((a) => a.slug === owner.slug);
  if (agent && !(await author.mayGive(agent.id))) throw new PlanRefusal(403, 'not_allowed', `«${task.title}» es de ${agent.name}, y no puedes hablar con ese agente.`);
}

// ---------------------------------------------------------------------------------------------------
// A person's changes, from the app

/** A task a person writes in the app; it starts as `todo` unless they say. */
export async function createTask(deps: PlanDeps, repo: RecordRepo, author: PersonAuthor, input: NewPlanTask): Promise<{ id: string }> {
  const owner = input.owner ? await resolveOwner(deps, author.orgId, input.owner) : null;
  await mayGive(author, null, owner);
  return commitPlan(deps, repo, author.orgId, async (at) => {
    if (input.milestone) await milestoneAt(at, input.milestone);
    const id = planIdFor(input.title, await at.ids('task'), 'tarea');
    const day = today(deps);
    const state = input.state ?? 'todo';
    at.put(
      'task',
      id,
      written(`«${input.title}»`, () =>
        writePlanTask(null, {
          title: input.title,
          state,
          owner: owner?.file ?? null,
          milestone: input.milestone ?? null,
          due: input.due ?? null,
          notes: input.notes ?? null,
          origin: { kind: 'app', messageId: null, by: signer(author), date: day, card: null },
          created: day,
          done: state === 'done' ? day : null,
        }),
      ),
    );
    return { message: `plan: ${author.name} añade «${input.title}»${ownerWords(owner)}`, result: { id } };
  });
}

/** A person changes a task: its title, state, owner, milestone, date or notes. */
export async function updateTask(deps: PlanDeps, repo: RecordRepo, author: PersonAuthor, id: string, patch: PlanTaskPatch): Promise<void> {
  planId(id, 'task');
  const day = today(deps);
  if (patch.done !== undefined && patch.done > day) throw new PlanRefusal(400, 'bad_done', 'Una tarea no puede estar hecha un día que aún no ha llegado.');
  const owner = patch.owner === undefined || patch.owner === null ? patch.owner : await resolveOwner(deps, author.orgId, patch.owner);
  const agents = begun(deps.store.agents(author.orgId));
  await commitPlan(deps, repo, author.orgId, async (at) => {
    const { raw, task } = await taskAt(at, id);
    await mayTouch(author, await agents, task);
    if (owner !== undefined) await mayGive(author, task.owner, owner);
    if (task.source && patch.state !== undefined) {
      throw new PlanRefusal(409, 'moves_with_code', `«${task.title}» se mueve con el código: su estado cambia con lo que llega a develop y a beta.`);
    }
    // The mirror would write the plan's title back.
    if (task.source && patch.title !== undefined) {
      throw new PlanRefusal(409, 'moves_with_code', `«${task.title}» se mueve con el código: su título es el de su plan.`);
    }
    if (patch.milestone) await milestoneAt(at, patch.milestone);
    const change: PlanTaskFileChange = {
      title: patch.title === undefined ? undefined : oneLine(patch.title),
      milestone: patch.milestone,
      due: patch.due,
      notes: patch.notes,
      ...(owner === undefined ? {} : { owner: owner?.file ?? null }),
      ...stateChange(task, patch.state, day, patch.done),
    };
    if (!putChanged(at, 'task', id, raw, written(`«${task.title}»`, () => writePlanTask(raw, change)), readPlanTask)) return { message: '', result: undefined };
    const said: string[] = [];
    if (change.state) said.push(`mueve «${task.title}» a ${ESTADO_WORDS[change.state]}`);
    if (owner !== undefined && !sameOwner(task.owner, owner?.file ?? null)) said.push(owner ? `da «${task.title}» a ${owner.label}` : `deja «${task.title}» sin nadie`);
    if (change.title !== undefined && change.title !== task.title) said.push(`renombra «${task.title}» a «${change.title}»`);
    if (!said.length) said.push(`cambia «${task.title}»`);
    return { message: `plan: ${author.name} ${said.join(', ')}`, result: undefined };
  });
}

/** A person deletes a task. One already gone is no error: the plan is as they want it. */
export async function deleteTask(deps: PlanDeps, repo: RecordRepo, author: PersonAuthor, id: string): Promise<void> {
  planId(id, 'task');
  const agents = begun(deps.store.agents(author.orgId));
  await commitPlan(deps, repo, author.orgId, async (at) => {
    const raw = await at.file('task', id);
    if (raw === null) return { message: '', result: undefined };
    let title = id;
    let task: ReadPlanTask | null = null;
    try {
      task = readPlanTask(raw);
      title = task.title;
    } catch {
      // A file that can't be read goes all the same, named by its id: it names no agent the app shows.
    }
    if (task) await mayTouch(author, await agents, task);
    if (task?.source) throw new PlanRefusal(409, 'moves_with_code', `«${title}» se mueve con el código: si la borras, volvería con su plan.`);
    at.put('task', id, null);
    return { message: `plan: ${author.name} borra «${title}»`, result: undefined };
  });
}

/**
 * «Guardar N» in «Revisar»: the proposals accepted, with the owner, milestone and date the person set,
 * and those discarded, in one commit. Accepting one already accepted, or discarding one already gone,
 * is no error (two people at once); accepting one that is gone, or discarding what is no proposal, is.
 * Tasks that name a milestone discarded here lose it.
 */
export async function answerProposals(deps: PlanDeps, repo: RecordRepo, author: PersonAuthor, answer: PlanProposalAnswer): Promise<void> {
  const accept = answer.accept ?? [];
  const owners = new Map<string, ResolvedOwner | null>();
  for (const a of accept) if (a.owner !== undefined) owners.set(a.id, a.owner ? await resolveOwner(deps, author.orgId, a.owner) : null);
  const agents = begun(deps.store.agents(author.orgId));
  await commitPlan(deps, repo, author.orgId, async (at) => {
    const accepted: string[] = [];
    const discarded: string[] = [];
    const goneMilestones = new Set<string>();
    for (const id of answer.acceptMilestones ?? []) {
      const raw = await at.file('milestone', id);
      if (raw === null) throw new PlanRefusal(409, 'proposal_gone', `El hito «${id}» ya no está entre las propuestas.`);
      const { milestone } = await milestoneAt(at, id);
      if (!milestone.proposal) continue;
      at.put('milestone', id, written(`«${milestone.title}»`, () => writePlanMilestone(raw, { proposal: false, doubt: null })));
      accepted.push(milestone.title);
    }
    for (const id of answer.discardMilestones ?? []) {
      if ((await at.file('milestone', id)) === null) continue;
      const { milestone } = await milestoneAt(at, id);
      if (!milestone.proposal) throw new PlanRefusal(409, 'not_a_proposal', `«${milestone.title}» ya está en el plan: ciérralo en vez de descartarlo.`);
      at.put('milestone', id, null);
      goneMilestones.add(id);
      discarded.push(milestone.title);
    }
    for (const a of accept) {
      if ((await at.file('task', a.id)) === null) throw new PlanRefusal(409, 'proposal_gone', `«${a.id}» ya no está entre las propuestas.`);
      const { raw, task } = await taskAt(at, a.id);
      if (!task.proposal) continue;
      if (a.milestone && goneMilestones.has(a.milestone)) throw new PlanRefusal(409, 'no_milestone', `«${task.title}» va a un hito que descartas.`);
      if (a.milestone) await milestoneAt(at, a.milestone);
      const owner = owners.has(a.id) ? owners.get(a.id)! : undefined;
      // Accepting a task for an agent gives it to the agent, whether the proposal named it or the person did.
      const final = owner === undefined ? task.owner : (owner?.file ?? null);
      const agent = final?.kind === 'agent' ? (await agents).find((x) => x.slug === final.slug) : undefined;
      await mayGive(author, null, agent ? { file: final!, label: agent.name, agentId: agent.id } : null);
      const change: PlanTaskFileChange = { proposal: false, doubt: null, milestone: a.milestone, due: a.due, ...(owner === undefined ? {} : { owner: owner?.file ?? null }) };
      at.put('task', a.id, written(`«${task.title}»`, () => writePlanTask(raw, change)));
      accepted.push(task.title);
    }
    for (const id of answer.discard ?? []) {
      if ((await at.file('task', id)) === null) continue;
      const { task } = await taskAt(at, id);
      if (!task.proposal) throw new PlanRefusal(409, 'not_a_proposal', `«${task.title}» ya está en el plan: bórrala en vez de descartarla.`);
      at.put('task', id, null);
      discarded.push(task.title);
    }
    if (goneMilestones.size) await clearMilestones(deps, at, author.orgId, goneMilestones);
    const said = [accepted.length ? `acepta ${titles(accepted, 'propuestas')}` : null, discarded.length ? `descarta ${titles(discarded, 'propuestas')}` : null].filter(Boolean);
    return { message: `plan: ${author.name} ${said.join(' y ')}`, result: undefined };
  });
}

/**
 * The tasks that name these milestones lose them: those the projection says name one, and those this write
 * changed. Each is read at the head, so one that changed since the projection is judged by its file.
 */
async function clearMilestones(deps: PlanDeps, at: PlanAt, orgId: string, gone: Set<string>) {
  const stored = (await deps.store.planFiles(orgId)).tasks.filter((t) => t.milestone !== null && gone.has(t.milestone)).map((t) => t.recordId);
  const ids = new Set([...stored, ...at.changedIds('task')]);
  for (const id of ids) {
    const raw = await at.file('task', id);
    if (raw === null) continue;
    let task: ReadPlanTask;
    try {
      task = readPlanTask(raw);
    } catch {
      continue; // a file that can't be read names no milestone the app shows
    }
    if (task.milestone !== null && gone.has(task.milestone)) at.put('task', id, written(`«${task.title}»`, () => writePlanTask(raw, { milestone: null })));
  }
}

/** A milestone a person writes in the app. */
export async function createMilestone(deps: PlanDeps, repo: RecordRepo, author: PersonAuthor, input: NewPlanMilestone): Promise<{ id: string }> {
  return commitPlan(deps, repo, author.orgId, async (at) => {
    const id = planIdFor(input.title, await at.ids('milestone'), 'hito');
    const day = today(deps);
    at.put(
      'milestone',
      id,
      written(`«${input.title}»`, () =>
        writePlanMilestone(null, {
          title: input.title,
          month: input.month,
          due: input.due ?? null,
          explanation: input.explanation ?? null,
          origin: { kind: 'app', messageId: null, by: signer(author), date: day, card: null },
        }),
      ),
    );
    return { message: `plan: ${author.name} crea el hito «${input.title}»`, result: { id } };
  });
}

/** A person changes a milestone, closes it (`closed: true`) or opens it again. */
export async function updateMilestone(deps: PlanDeps, repo: RecordRepo, author: PersonAuthor, id: string, patch: PlanMilestonePatch): Promise<void> {
  planId(id, 'milestone');
  await commitPlan(deps, repo, author.orgId, async (at) => {
    const { raw, milestone } = await milestoneAt(at, id);
    const change = patch.title === undefined ? patch : { ...patch, title: oneLine(patch.title) };
    if (!putChanged(at, 'milestone', id, raw, written(`«${milestone.title}»`, () => writePlanMilestone(raw, change)), readPlanMilestone)) return { message: '', result: undefined };
    const verb = patch.closed === true && !milestone.closed ? 'cierra' : patch.closed === false && milestone.closed ? 'abre otra vez' : 'cambia';
    return { message: `plan: ${author.name} ${verb} el hito «${milestone.title}»`, result: undefined };
  });
}

/**
 * A Trello board's export as proposals (roadmap.md, «Traer de Trello»), signed by who imports it. A card
 * already brought by an earlier import is left out; a card's member who is a member here by name is its owner.
 */
export async function importTrello(deps: PlanDeps, repo: RecordRepo, author: PersonAuthor, exported: unknown): Promise<TrelloImportResult> {
  let board: ReturnType<typeof readTrelloExport>;
  try {
    board = readTrelloExport(exported);
  } catch (e) {
    throw new PlanRefusal(400, 'not_trello', `No lo puedo traer: ${why(e)}.`);
  }
  const brought = new Set((await deps.store.planFiles(author.orgId)).tasks.flatMap((t) => (t.card ? [t.card] : [])));
  const cards = board.cards.filter((c) => !brought.has(c.card));
  if (cards.length > PLAN_LIMITS.trelloCards) {
    throw new PlanRefusal(400, 'too_many', `El tablero tiene ${cards.length} tarjetas abiertas; traigo hasta ${PLAN_LIMITS.trelloCards} de una vez. Archiva las que ya no valen y vuelve a exportarlo.`);
  }
  const already = board.cards.length - cards.length;
  if (!cards.length) return { proposed: 0, already };
  const members = new Map((await deps.store.planMembers(author.orgId)).map((m) => [fold(m.name), m.name]));
  return commitPlan(deps, repo, author.orgId, async (at) => {
    const taken = await at.ids('task');
    const day = today(deps);
    for (const c of cards) {
      const id = planIdFor(c.title, taken, 'tarea');
      taken.add(id);
      const person = c.person ? members.get(fold(c.person)) : undefined;
      at.put(
        'task',
        id,
        written(`«${c.title}»`, () =>
          writePlanTask(null, {
            title: c.title,
            state: c.state,
            owner: person ? { kind: 'person', name: person } : null,
            due: c.due,
            notes: c.notes,
            proposal: true,
            proposedBy: signer(author),
            origin: { kind: 'trello', messageId: null, by: signer(author), date: day, card: c.card },
            created: day,
            done: c.state === 'done' ? (c.lastActivity ?? day) : null,
          }),
        ),
      );
    }
    const from = board.name ? ` («${board.name}»)` : '';
    return { message: `plan: ${author.name} trae ${cards.length} tarjetas de Trello${from}`, result: { proposed: cards.length, already } };
  });
}

// ---------------------------------------------------------------------------------------------------
// An agent's changes (PR 3 wires the tools)

/** Where an agent's proposal came from: a voice note or a message. Trello's and the app's are Ghostaff's to write. */
export interface ProposedOrigin {
  kind: 'audio' | 'message';
  messageId: string | null;
  by: string | null;
  date: string | null;
}

const originOf = (o: ProposedOrigin): PlanOrigin => ({ kind: o.kind, messageId: o.messageId, by: o.by, date: o.date, card: null });

/** A milestone an agent proposes. */
export interface ProposedMilestone {
  title: string;
  month: string;
  due?: string | null;
  explanation?: string | null;
  /** Why it comes unticked: it was said loosely. */
  doubt?: string | null;
  origin: ProposedOrigin;
}

/** A task an agent proposes. `milestone` is a milestone's id, or the title of one proposed in the same call. */
export interface ProposedTask {
  title: string;
  state?: PlanState;
  /** An agent by its folder, a person by their name as said. */
  owner?: PlanFileOwner | null;
  milestone?: string | null;
  due?: string | null;
  notes?: string | null;
  doubt?: string | null;
  origin: ProposedOrigin;
}

/** What a proposal repeats: an open task or milestone, or a proposal waiting in «Revisar» (`id` null: one of the same call). */
export interface PlanDuplicate {
  kind: 'task' | 'milestone';
  /** The proposal's title, as given. */
  title: string;
  of: { id: string | null; title: string; proposal: boolean };
}

/** What `proposePlan` did. */
export interface Proposed {
  /** The ids written. */
  milestones: string[];
  tasks: string[];
  /** For each milestone given, in order: the id it was written with, or of the one it repeats. */
  milestoneOf: string[];
  /** What was not written, as near-identical to what the plan has (planDuplicates.ts). */
  duplicates: PlanDuplicate[];
}

/**
 * An agent proposes milestones and tasks (`proponer_plan`, and Dirección from General): written as proposals, signed
 * with its name, for a person to accept in «Revisar». No agent creates an accepted task. A proposal whose title is
 * near-identical to an open task or milestone, a waiting proposal, or one before it in the same call is not written
 * (plan-tab-v2.md, B.5), and is returned in `duplicates`; a task naming a milestone dropped so goes to the one it
 * repeats. Returns the ids written; nothing is committed when everything was already there.
 */
export async function proposePlan(
  deps: AgentPlanDeps,
  repo: RecordRepo,
  author: AgentAuthor,
  proposal: { milestones?: ProposedMilestone[]; tasks?: ProposedTask[] },
): Promise<Proposed> {
  const given = {
    milestones: (proposal.milestones ?? []).map((m) => ({ ...m, title: oneLine(m.title) })),
    tasks: (proposal.tasks ?? []).map((t) => ({ ...t, title: oneLine(t.title) })),
  };
  if (!given.milestones.length && !given.tasks.length) throw new PlanRefusal(400, 'empty', 'No hay nada que proponer.');
  if (given.milestones.length + given.tasks.length > PLAN_LIMITS.batch) throw new PlanRefusal(400, 'too_many', `Propón hasta ${PLAN_LIMITS.batch} cosas de una vez.`);
  const slugs = new Set((await deps.store.agents(author.orgId)).flatMap((a) => (a.slug ? [a.slug] : [])));
  for (const t of given.tasks) {
    if (t.owner?.kind === 'agent' && !slugs.has(t.owner.slug)) throw new PlanRefusal(404, 'no_agent', `No hay ningún agente con la carpeta «${t.owner.slug}».`);
  }

  const plan = await deps.read(author.orgId);
  const duplicates: PlanDuplicate[] = [];
  /** What a proposal is checked against: the plan's open ones, then those of this call kept before it. */
  const unique = <T extends { title: string }>(kind: PlanDuplicate['kind'], list: T[], open: Array<{ id: string; title: string; proposal: boolean }>) => {
    const kept: T[] = [];
    const repeats = new Map<T, PlanDuplicate['of']>();
    for (const x of list) {
      const inPlan = findDuplicate(x.title, open);
      const inCall = inPlan ? undefined : findDuplicate(x.title, kept);
      const of = inPlan ? { id: inPlan.id, title: inPlan.title, proposal: inPlan.proposal } : inCall ? { id: null, title: inCall.title, proposal: true } : null;
      if (!of) {
        kept.push(x);
        continue;
      }
      repeats.set(x, of);
      duplicates.push({ kind, title: x.title, of });
    }
    return { kept, repeats };
  };
  const ms = unique('milestone', given.milestones, plan.milestones.filter((m) => !m.closed));
  const ts = unique('task', given.tasks, plan.tasks.filter((t) => t.state !== 'done'));
  if (duplicates.length) log.info('engine.plan.propose.duplicates', { orgId: author.orgId, by: author.slug, of: duplicates.map((d) => `${d.kind}:${d.of.id ?? 'same-call'}`) });

  return commitPlan(deps, repo, author.orgId, async (at) => {
    const day = today(deps);
    const out: Proposed = { milestones: [], tasks: [], milestoneOf: [], duplicates };
    const byTitle = new Map<string, string>();
    const milestoneIds = await at.ids('milestone');
    for (const m of ms.kept) {
      const id = planIdFor(m.title, milestoneIds, 'hito');
      milestoneIds.add(id);
      byTitle.set(fold(m.title), id);
      at.put(
        'milestone',
        id,
        written(`«${m.title}»`, () =>
          writePlanMilestone(null, { title: m.title, month: m.month, due: m.due ?? null, explanation: m.explanation ?? null, proposal: true, proposedBy: signer(author), doubt: m.doubt ?? null, origin: originOf(m.origin) }),
        ),
      );
      out.milestones.push(id);
    }
    // A milestone not written stands for the one it repeats: the plan's, or the one of this call it repeats.
    for (const [m, of] of ms.repeats) {
      const id = of.id ?? byTitle.get(fold(of.title));
      if (id && !byTitle.has(fold(m.title))) byTitle.set(fold(m.title), id);
    }
    out.milestoneOf = given.milestones.map((m) => byTitle.get(fold(m.title))!);
    const taskIds = await at.ids('task');
    for (const t of ts.kept) {
      let milestone: string | null = null;
      if (t.milestone) {
        // An id the plan has wins over the title of one proposed now: «ios» named by id is not a new «iOS».
        milestone = PLAN_ID.test(t.milestone) && milestoneIds.has(t.milestone) ? t.milestone : (byTitle.get(fold(t.milestone)) ?? null);
        if (!milestone) throw new PlanRefusal(404, 'no_milestone', `«${t.title}»: no hay ningún hito «${t.milestone}» (da su id, o el título de uno que propones ahora).`);
      }
      const id = planIdFor(t.title, taskIds, 'tarea');
      taskIds.add(id);
      const state = t.state ?? 'todo';
      at.put(
        'task',
        id,
        written(`«${t.title}»`, () =>
          writePlanTask(null, {
            title: t.title,
            state,
            owner: t.owner ?? null,
            milestone,
            due: t.due ?? null,
            notes: t.notes ?? null,
            proposal: true,
            proposedBy: signer(author),
            doubt: t.doubt ?? null,
            origin: originOf(t.origin),
            created: day,
            done: state === 'done' ? day : null,
          }),
        ),
      );
      out.tasks.push(id);
    }
    return { message: `plan: ${author.name} propone ${titles([...ms.kept, ...ts.kept].map((x) => x.title), 'cosas')}`, result: out };
  });
}

/** The main agent's line on a milestone (`nota`): whether it gets there. Null takes it away. Only the main agent is given this. */
export async function setMilestoneNote(deps: PlanDeps, repo: RecordRepo, author: AgentAuthor, milestoneId: string, note: string | null): Promise<void> {
  planId(milestoneId, 'milestone');
  await commitPlan(deps, repo, author.orgId, async (at) => {
    const { raw, milestone } = await milestoneAt(at, milestoneId);
    if ((milestone.note ?? null) === (note?.trim() || null)) return { message: '', result: undefined };
    at.put('milestone', milestoneId, written(`«${milestone.title}»`, () => writePlanMilestone(raw, { note: note?.trim() || null })));
    return { message: `plan: ${author.name} ${note?.trim() ? 'escribe sobre el' : 'quita su nota del'} hito «${milestone.title}»`, result: undefined };
  });
}

/**
 * An agent changes a task of its own (`actualizar_tarea`): its state, and its notes, whole (`notes`) or a line added
 * at their end, dated (`addNote`). Never a proposal, never another's.
 */
export async function updateOwnTask(
  deps: PlanDeps,
  repo: RecordRepo,
  author: AgentAuthor,
  id: string,
  change: { state?: PlanState; notes?: string | null; addNote?: string },
): Promise<void> {
  planId(id, 'task');
  await commitPlan(deps, repo, author.orgId, async (at) => {
    const { raw, task } = await taskAt(at, id);
    if (task.owner?.kind !== 'agent' || task.owner.slug !== author.slug) throw new PlanRefusal(403, 'not_yours', `«${task.title}» no es una tarea tuya.`);
    if (task.proposal) throw new PlanRefusal(409, 'proposal', `«${task.title}» aún es una propuesta: espera a que una persona la acepte.`);
    if (task.source && change.state !== undefined) {
      throw new PlanRefusal(409, 'moves_with_code', 'Esta tarea se mueve con el código: se cerrará sola cuando su código llegue a beta. Apunta en notas lo que hiciste.');
    }
    const day = today(deps);
    let notes = change.notes;
    const added = change.addNote ? oneLine(change.addNote) : '';
    if (added) {
      const before = (notes === undefined ? task.notes : notes)?.trimEnd() ?? '';
      notes = `${before ? `${before}\n` : ''}${day}: ${added}`;
      if (notes.length > PLAN_LIMITS.notes) {
        throw new PlanRefusal(400, 'notes_full', `Las notas de «${task.title}» pasarían de ${PLAN_LIMITS.notes} caracteres: reescríbelas enteras, más cortas, con \`notas\`.`);
      }
    }
    const next: PlanTaskFileChange = { notes, ...stateChange(task, change.state, day) };
    if (!putChanged(at, 'task', id, raw, written(`«${task.title}»`, () => writePlanTask(raw, next)), readPlanTask)) return { message: '', result: undefined };
    return { message: `plan: ${author.name} ${next.state ? `mueve «${task.title}» a ${ESTADO_WORDS[next.state]}` : `apunta en «${task.title}»`}`, result: undefined };
  });
}

/**
 * The engine puts in progress the tasks it wakes an agent for (planWakes.ts; plan-tab-v2.md, decision 5), rather than
 * trusting the agent to say so; the agent still marks them done. Only those still to do, accepted and the agent's:
 * one a person moved or gave away meanwhile is left as it is. One commit, signed by Ghostaff, which moved them. The
 * projection keeps `agent_told_at`, so this wakes nobody again. Returns the ids moved.
 */
export async function startTasks(deps: PlanDeps, repo: RecordRepo, agent: AgentAuthor, ids: readonly string[]): Promise<string[]> {
  return commitPlan(deps, repo, agent.orgId, async (at) => {
    const moved: Array<{ id: string; title: string }> = [];
    for (const id of ids) {
      const raw = PLAN_ID.test(id) ? await at.file('task', id) : null;
      if (raw === null) continue;
      let task: ReadPlanTask;
      try {
        task = readPlanTask(raw);
      } catch {
        continue; // the sync names a file it can't read; there is no task here to start
      }
      if (task.proposal || task.state !== 'todo' || task.owner?.kind !== 'agent' || task.owner.slug !== agent.slug) continue;
      at.put('task', id, written(`«${task.title}»`, () => writePlanTask(raw, { state: 'doing', done: null })));
      moved.push({ id, title: task.title });
    }
    return { message: `plan: Ghostaff pone en marcha ${titles(moved.map((t) => t.title), 'tareas')} al avisar a ${agent.name}`, result: moved.map((t) => t.id) };
  });
}

// ---------------------------------------------------------------------------------------------------
// The routes' input, checked strictly (app.ts): a bad field is refused, never guessed.

const bad = (message: string) => new PlanRefusal(400, 'bad_request', message);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function body(v: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad('a JSON object is required');
  const o = v as Record<string, unknown>;
  const unknown = Object.keys(o).filter((k) => !keys.includes(k));
  if (unknown.length) throw bad(`unknown fields: ${unknown.join(', ')}`);
  return o;
}

function title(v: unknown, max: number): string {
  const s = typeof v === 'string' ? oneLine(v) : '';
  if (!s || s.length > max) throw bad(`title must be 1 to ${max} characters`);
  return s;
}

/** Undefined stays undefined (no change); null takes it away. */
function optional<T>(v: unknown, read: (v: unknown) => T): T | null | undefined {
  return v === undefined ? undefined : v === null ? null : read(v);
}

const words = (field: string, max: number) => (v: unknown) => {
  if (typeof v !== 'string') throw bad(`${field} must be text`);
  const s = v.trim();
  if (s.length > max) throw bad(`${field} is over ${max} characters`);
  return s;
};
const dayOf = (field: string) => (v: unknown) => {
  if (!isPlanDay(v)) throw bad(`${field} must be a day, YYYY-MM-DD`);
  return v;
};
const monthOf = (v: unknown) => {
  if (!isPlanMonth(v)) throw bad('month must be YYYY-MM');
  return v;
};
const stateOf = (v: unknown) => {
  if (!isPlanState(v)) throw bad('state must be todo, doing or done');
  return v;
};
/** An id the routes name: a file's, so it can never leave `plan/`. */
export function planRecordId(v: unknown, field = 'id'): string {
  if (typeof v !== 'string' || !PLAN_ID.test(v)) throw bad(`${field} must be a plan id`);
  return v;
}
const ownerOf = (v: unknown): PlanOwnerInput => {
  const o = body(v, ['kind', 'agentId', 'userId']);
  if (o.kind === 'agent' && typeof o.agentId === 'string' && UUID.test(o.agentId) && o.userId === undefined) return { kind: 'agent', agentId: o.agentId };
  if (o.kind === 'person' && typeof o.userId === 'string' && UUID.test(o.userId) && o.agentId === undefined) return { kind: 'person', userId: o.userId };
  throw bad('owner must be { kind: agent, agentId } or { kind: person, userId }');
};
/** Text that, emptied, is taken away. */
const emptied = (s: string | null | undefined) => (s === '' ? null : s);

export function parseNewTask(v: unknown): NewPlanTask {
  const o = body(v, ['title', 'state', 'owner', 'milestone', 'due', 'notes']);
  return {
    title: title(o.title, PLAN_LIMITS.taskTitle),
    state: o.state === undefined ? undefined : stateOf(o.state),
    owner: optional(o.owner, ownerOf),
    milestone: optional(o.milestone, (x) => planRecordId(x, 'milestone')),
    due: optional(o.due, dayOf('due')),
    notes: emptied(optional(o.notes, words('notes', PLAN_LIMITS.notes))),
  };
}

export function parseTaskPatch(v: unknown): PlanTaskPatch {
  const o = body(v, ['title', 'state', 'owner', 'milestone', 'due', 'notes', 'done']);
  if (!Object.keys(o).length) throw bad('nothing to change');
  if (o.done !== undefined && o.state !== 'done') throw bad('done goes only with state done');
  const patch: PlanTaskPatch = {
    title: o.title === undefined ? undefined : title(o.title, PLAN_LIMITS.taskTitle),
    state: o.state === undefined ? undefined : stateOf(o.state),
    owner: optional(o.owner, ownerOf),
    milestone: optional(o.milestone, (x) => planRecordId(x, 'milestone')),
    due: optional(o.due, dayOf('due')),
    notes: emptied(optional(o.notes, words('notes', PLAN_LIMITS.notes))),
    done: o.done === undefined ? undefined : dayOf('done')(o.done),
  };
  return Object.fromEntries(Object.entries(patch).filter(([, x]) => x !== undefined)) as PlanTaskPatch;
}

export function parseProposalAnswer(v: unknown): PlanProposalAnswer {
  const o = body(v, ['accept', 'discard', 'acceptMilestones', 'discardMilestones']);
  const list = <T>(x: unknown, field: string, read: (e: unknown) => T): T[] => {
    if (x === undefined) return [];
    if (!Array.isArray(x)) throw bad(`${field} must be a list`);
    return x.map(read);
  };
  const accept = list(o.accept, 'accept', (e): PlanProposalAccept => {
    const a = body(e, ['id', 'owner', 'milestone', 'due']);
    const out: PlanProposalAccept = { id: planRecordId(a.id) };
    if (a.owner !== undefined) out.owner = optional(a.owner, ownerOf);
    if (a.milestone !== undefined) out.milestone = optional(a.milestone, (x) => planRecordId(x, 'milestone'));
    if (a.due !== undefined) out.due = optional(a.due, dayOf('due'));
    return out;
  });
  const answer: PlanProposalAnswer = {
    accept,
    discard: list(o.discard, 'discard', (e) => planRecordId(e)),
    acceptMilestones: list(o.acceptMilestones, 'acceptMilestones', (e) => planRecordId(e)),
    discardMilestones: list(o.discardMilestones, 'discardMilestones', (e) => planRecordId(e)),
  };
  const tasks = [...accept.map((a) => a.id), ...answer.discard!];
  const milestones = [...answer.acceptMilestones!, ...answer.discardMilestones!];
  if (!tasks.length && !milestones.length) throw bad('nothing to accept or discard');
  if (tasks.length + milestones.length > PLAN_LIMITS.batch) throw bad(`at most ${PLAN_LIMITS.batch} at once`);
  if (new Set(tasks).size !== tasks.length || new Set(milestones).size !== milestones.length) throw bad('an id is named twice');
  return answer;
}

export function parseNewMilestone(v: unknown): NewPlanMilestone {
  const o = body(v, ['title', 'month', 'due', 'explanation']);
  return {
    title: title(o.title, PLAN_LIMITS.milestoneTitle),
    month: monthOf(o.month),
    due: optional(o.due, dayOf('due')),
    explanation: emptied(optional(o.explanation, words('explanation', PLAN_LIMITS.explanation))),
  };
}

export function parseMilestonePatch(v: unknown): PlanMilestonePatch {
  const o = body(v, ['title', 'month', 'due', 'explanation', 'closed']);
  if (!Object.keys(o).length) throw bad('nothing to change');
  if (o.closed !== undefined && typeof o.closed !== 'boolean') throw bad('closed must be true or false');
  const patch: PlanMilestonePatch = {
    title: o.title === undefined ? undefined : title(o.title, PLAN_LIMITS.milestoneTitle),
    month: o.month === undefined ? undefined : monthOf(o.month),
    due: optional(o.due, dayOf('due')),
    explanation: emptied(optional(o.explanation, words('explanation', PLAN_LIMITS.explanation))),
    closed: o.closed as boolean | undefined,
  };
  return Object.fromEntries(Object.entries(patch).filter(([, x]) => x !== undefined)) as PlanMilestonePatch;
}

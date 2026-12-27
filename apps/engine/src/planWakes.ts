// Waking an agent given a task of the plan (docs/decisions/roadmap.md, PR 3; plan.ts, planTools.ts).
//
// A task that is not a proposal, given to an agent (`plan_tasks.agent_id`, resolved by the sync from the file's
// `quien: { agente }`) and not done, gives that agent one turn in its chat: what the task is, and that it says how it
// goes with `actualizar_tarea`. Each task is claimed once (`agent_told_at`, set in one statement that checks it still
// holds); the database clears it when the task goes to another agent (plan_tasks_agent_changed), which is then told.
// Mirrors decisionWakes.ts: the turn is as a person who can talk in that chat, and a busy chat waits for the next tick.
//
// The tasks it is told that are still to do move to «en marcha» first (plan.ts startTasks; plan-tab-v2.md, decision
// 5), a record write signed by Ghostaff, so the board shows the work started without trusting the agent to say so; it
// still marks them done. They were claimed before they moved, and the projection keeps `agent_told_at`: no new wake.

import type { SupabaseClient } from '@supabase/supabase-js';
import { tellsNothing } from '@ghostaff/shared/services';
import { type ChatAgent, type ChatDeps, speakUnasked } from './chat';
import { log, nameOnly } from './log';
import { fold, startTasks } from './plan';
import { PLAN_UPDATE_TOOL } from './planTools';
import { step } from './tools';
import { AGENTS_MAY_WORK, workingOrg } from './openOrgs';

/** A task given to an agent that has not been told yet. */
export interface TaskToTell {
  /** The row's id: what is claimed. */
  rowId: string;
  /** The file's id: what the agent names it by. */
  id: string;
  orgId: string;
  agentId: string;
  title: string;
  state: 'todo' | 'doing';
  notes: string | null;
  due: string | null;
  milestone: string | null;
  /** Who gave it or said it (`origen.por`), as they sign; null when unknown. */
  by: string | null;
  /** It mirrors a plan of the code: its state moves with the code, and its agent only writes notes (plan.ts). */
  fromCode: boolean;
}

/** A member who may give the agent its turn: whoever gave the task first, then the owners. */
export interface PlanMemberRole {
  userId: string;
  name: string;
  owner: boolean;
}

export interface PlanWakeStore {
  /**
   * Tasks given to an agent, accepted and open, not yet told, oldest change first. Never a hidden mirrored one: it
   * stays untold, and is due once it shows.
   */
  due(limit: number): Promise<TaskToTell[]>;
  /** The titles of the organisation's milestones, by id. */
  milestones(orgId: string): Promise<Map<string, string>>;
  members(orgId: string): Promise<PlanMemberRole[]>;
  /** Claims them for `agentId` in one statement, while each still holds; the row ids this call claimed. */
  claim(agentId: string, rowIds: string[]): Promise<string[]>;
}

/**
 * Tasks one tick looks at, and how many one turn tells. Wide, so one agent with many tasks waiting (a busy chat, a
 * big import accepted for it) leaves the others in reach: each agent's group is tried, a few tasks at a time.
 */
const BATCH = 500;
export const TASKS_PER_TURN = 5;
const STEP = step('Mirando una tarea nueva', 'tasks');

const dayName = (day: string) => new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${day}T12:00:00Z`));

/** One task as the agent is told it. */
function taskWords(t: TaskToTell, milestones: ReadonlyMap<string, string>): string {
  const m = t.milestone ? milestones.get(t.milestone) : undefined;
  return (
    `«${t.title}» (id ${t.id}${t.state === 'doing' ? ', ya en marcha' : ''})` +
    (t.by ? `, de ${t.by}` : '') +
    (m ? `, del hito «${m}»` : '') +
    (t.due ? `, para el ${dayName(t.due)}` : '') +
    (t.notes ? `. Notas: ${t.notes.replace(/\s+/g, ' ').trim().slice(0, 1000)}` : '')
  );
}

/** What the agent is told of a task that comes from code, in place of marking it done. */
const FROM_CODE = 'Esta tarea viene del código: se cerrará sola cuando su código llegue a beta. Apunta en notas lo que hiciste.';

/** How the agent says how its tasks go. Those from code it doesn't move, so each is told apart from the rest. */
function reportWords(tasks: TaskToTell[]): string {
  const own = tasks.filter((t) => !t.fromCode);
  const code = tasks.filter((t) => t.fromCode);
  const started = tasks.every((t) => t.state === 'doing');
  const already = started ? `Ya ${tasks.length === 1 ? 'está' : 'están'} en marcha en el plan. ` : '';
  if (!own.length && code.length === 1) return `${already}${FROM_CODE}`;
  const moved = own.every((t) => t.state === 'doing')
    ? `${code.length ? 'al' : 'Al'} avanzar y al acabar, díselo al plan con ${PLAN_UPDATE_TOOL} (hecha al acabar, y una línea con lo que hiciste).`
    : `${code.length ? 'al' : 'Al'} empezar, al avanzar y al acabar, díselo al plan con ${PLAN_UPDATE_TOOL} (en-marcha, hecha, y una línea con lo que hiciste).`;
  if (!code.length) return `${already}${moved}`;
  return already + [...code.map((t) => `«${t.title}»: ${FROM_CODE}`), ...(own.length ? [`${own.length === 1 ? 'En la otra' : 'En las demás'}, ${moved}`] : [])].join(' ');
}

/**
 * The engine's words to the agent: the tasks it was given, and how it says how they go. Those already in progress
 * (moved by the engine as it wakes it) need only their progress and their end; those from code, only notes. Pure.
 */
export function taskWakeLine(tasks: TaskToTell[], milestones: ReadonlyMap<string, string>): string {
  const one = tasks.length === 1;
  return (
    `[Ghostaff: te han dado ${one ? 'una tarea' : `${tasks.length} tareas`} del plan de la organización: ` +
    tasks.map((t) => taskWords(t, milestones)).join('; ') +
    '. Ponte con ' +
    (one ? 'ella' : 'ellas') +
    ': hazla ahora si puedes, o di en una o dos frases cómo y cuándo la harás, y qué necesitas si te falta algo. ' +
    `${reportWords(tasks)}]`
  );
}

/**
 * The claimed tasks still to do, put in progress before the agent hears of them (plan.ts startTasks), as they will be
 * told. Without the plan, a folder or a record, they stay as they are. A failure costs the move, not the wake, which
 * is claimed already: it is logged, and the agent is told to move them itself.
 */
async function startClaimed(deps: ChatDeps, agent: ChatAgent, tasks: TaskToTell[]): Promise<TaskToTell[]> {
  const todo = tasks.filter((t) => t.state === 'todo').map((t) => t.id);
  if (!todo.length || !deps.plan || !deps.memory || !agent.slug) return tasks;
  try {
    const repo = await deps.memory.repoFor(agent.orgId);
    if (!repo) return tasks;
    const moved = new Set(await startTasks(deps.plan, repo, { orgId: agent.orgId, agentId: agent.id, slug: agent.slug, name: agent.name }, todo));
    return tasks.map((t) => (moved.has(t.id) ? { ...t, state: 'doing' as const } : t));
  } catch (e) {
    log.error('engine.plan.wake.start.failed', { agentId: agent.id, tasks: todo, error: e });
    return tasks;
  }
}

/**
 * On the tick: one turn for each agent given tasks it hasn't been told, in its own chat, as the person who gave them
 * (or an owner) while they can talk there. A busy chat is tried again on the next tick; a task that can wake nobody
 * is claimed and passed over. Returns the turns written.
 */
export async function wakeTasked(deps: ChatDeps, store: PlanWakeStore): Promise<number> {
  const groups = new Map<string, TaskToTell[]>();
  for (const t of await store.due(BATCH)) groups.set(t.agentId, [...(groups.get(t.agentId) ?? []), t]);
  let woken = 0;
  for (const group of groups.values()) {
    try {
      if (await wake(deps, store, group.slice(0, TASKS_PER_TURN))) woken += 1;
    } catch (e) {
      log.error('engine.plan.wake.failed', { agentId: group[0]!.agentId, tasks: group.map((t) => t.id), error: e });
    }
  }
  return woken;
}

async function wake(deps: ChatDeps, store: PlanWakeStore, tasks: TaskToTell[]): Promise<boolean> {
  const first = tasks[0]!;
  const rowIds = tasks.map((t) => t.rowId);
  const pass = async (reason: string) => {
    await store.claim(first.agentId, rowIds);
    log.info('engine.plan.wake.skipped', { agentId: first.agentId, tasks: tasks.map((t) => t.id), reason });
    return false;
  };
  const agent = await deps.chat.agent(first.agentId);
  if (!agent || agent.orgId !== first.orgId) return pass('the agent is gone');
  // A job agent answers only through its job: it has no turn of its own in a chat.
  if (agent.runner === 'ordago_job') return pass('a job agent');
  const thread = await deps.chat.thread(await deps.chat.agentChat(agent.id));
  if (!thread || thread.agentId !== agent.id) return pass('no chat of its own');

  const members = await store.members(agent.orgId);
  const named = new Set(tasks.flatMap((t) => (t.by ? [fold(t.by)] : [])));
  const candidates = [...members.filter((m) => named.has(fold(m.name))), ...members.filter((m) => m.owner && !named.has(fold(m.name)))];
  let who: string | null = null;
  for (const c of candidates) {
    if ((await deps.chat.threadLevelFor(thread.id, c.userId)) === 'talk') {
      who = c.userId;
      break;
    }
  }
  if (!who) return pass('nobody who can talk there');

  const milestones = await store.milestones(agent.orgId);
  const replyId = await deps.chat.startReply(thread, agent, [STEP]);
  // The agent is answering in that chat right now: the next tick tries again.
  if (!replyId) return false;
  let claimed: Set<string>;
  try {
    claimed = new Set(await store.claim(agent.id, rowIds));
  } catch (e) {
    // Nothing was said: the empty reply goes, so it holds no chat, and the tasks wait for the next tick.
    await deps.chat.deleteMessage(replyId).catch((f: unknown) => log.warn('engine.plan.wake.release.failed', { error: nameOnly(f) }));
    throw e;
  }
  if (!claimed.size) {
    await deps.chat.deleteMessage(replyId);
    return false;
  }
  const line = taskWakeLine(
    await startClaimed(
      deps,
      agent,
      tasks.filter((t) => claimed.has(t.rowId)),
    ),
    milestones,
  );
  // Claimed: a throw before the reply is written ends it failed (speakUnasked), or it would hold the chat.
  const said = await speakUnasked(deps, thread, agent, replyId, line, who, STEP);
  if (said.ok && tellsNothing(said.text)) {
    await deps.chat.deleteMessage(replyId);
    return false;
  }
  await deps.chat.touchThread(thread.id).catch((e: unknown) => log.warn('engine.plan.wake.touch.failed', { error: nameOnly(e) }));
  log.info('engine.plan.wake.done', { agentId: agent.id, ok: said.ok });
  return said.ok;
}

interface DueRow {
  id: string;
  record_id: string;
  org_id: string;
  agent_id: string;
  title: string;
  state: 'todo' | 'doing';
  notes: string | null;
  due: string | null;
  milestone: string | null;
  by: string | null;
  source_repo: string | null;
}

/** The store over Supabase with the service role. */
export function supabasePlanWakeStore(admin: SupabaseClient): PlanWakeStore {
  return {
    async due(limit) {
      const { data, error } = await admin
        .from('plan_tasks')
        .select(`id, record_id, org_id, agent_id, title, state, notes, due, milestone, by:origin->>by, source_repo, ${workingOrg('plan_tasks')}`)
        .is(...AGENTS_MAY_WORK)
        .not('agent_id', 'is', null)
        .eq('proposal', false)
        .neq('state', 'done')
        .is('agent_told_at', null)
        // The computed field (20261224200000_plan_sources.sql): filtered there, so a hidden task takes no place in the batch.
        .eq('mirror_shown', true)
        .order('updated_at', { ascending: true })
        .limit(limit)
        .returns<DueRow[]>();
      if (error) throw error;
      return (data ?? []).map((r) => ({
        rowId: r.id,
        id: r.record_id,
        orgId: r.org_id,
        agentId: r.agent_id,
        title: r.title,
        state: r.state,
        notes: r.notes,
        due: r.due,
        milestone: r.milestone,
        by: r.by,
        fromCode: r.source_repo !== null,
      }));
    },
    async milestones(orgId) {
      const { data, error } = await admin.from('plan_milestones').select('record_id, title').eq('org_id', orgId).returns<Array<{ record_id: string; title: string }>>();
      if (error) throw error;
      return new Map((data ?? []).map((m) => [m.record_id, m.title]));
    },
    async members(orgId) {
      const { data, error } = await admin.from('memberships').select('user_id, display_name, role').eq('org_id', orgId).returns<Array<{ user_id: string; display_name: string; role: string }>>();
      if (error) throw error;
      return (data ?? []).map((m) => ({ userId: m.user_id, name: m.display_name, owner: m.role === 'owner' }));
    },
    async claim(agentId, rowIds) {
      if (!rowIds.length) return [];
      const { data, error } = await admin
        .from('plan_tasks')
        .update({ agent_told_at: new Date().toISOString() })
        .in('id', rowIds)
        .eq('agent_id', agentId)
        .eq('proposal', false)
        .neq('state', 'done')
        .is('agent_told_at', null)
        .select('id')
        .returns<{ id: string }[]>();
      if (error) throw error;
      return (data ?? []).map((r) => r.id);
    },
  };
}

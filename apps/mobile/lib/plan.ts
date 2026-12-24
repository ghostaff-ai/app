import {
  type Agent,
  type AgentLevel,
  type CodeEvidence,
  milestoneProgress,
  type OrgMember,
  type Plan,
  type PlanMilestone,
  type PlanOrigin,
  type PlanOwner,
  type PlanOwnerInput,
  type PlanProposalAnswer,
  type PlanState,
  type PlanTask,
  type PlanTaskSource,
  PLAN_LIMITS,
  planProposals,
  stripMilestones,
  describeError,
} from '@ghostaff/shared';
import { EngineError } from '@ghostaff/shared/services';
import { MONTHS_LONG, shortDate, todayIso } from '@/lib/format';
import { type GhostId, isGhostId } from '@/lib/team';

// What the Plan tab shows (docs/decisions/roadmap.md, «Pull request 2»), worked out from the plan
// as read and what the app already knows (who is at work, which decisions wait), so the screens only
// draw. The board's own rules (progress, columns, the strip) are @ghostaff/shared's plan.ts, shared with
// the engine; this file is how the app words and arranges them.

export const STATE_TABS: readonly { state: PlanState; label: string }[] = [
  { state: 'todo', label: 'Por hacer' },
  { state: 'doing', label: 'En marcha' },
  { state: 'done', label: 'Hechas' },
];

/** A task's state, said of one task. */
export const STATE_ONE: Record<PlanState, string> = { todo: 'Por hacer', doing: 'En marcha', done: 'Hecha' };

/** What an empty column says. */
export const EMPTY_COLUMN: Record<PlanState, string> = {
  todo: 'Nada por hacer aquí.',
  doing: 'Nadie está con esto ahora.',
  done: 'Aún no hay nada hecho.',
};

/** The first day: no milestone and no task yet, not even proposed. */
export const isFirstDay = (plan: Plan) => plan.milestones.length === 0 && plan.tasks.length === 0;

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A month on the strip: «Diciembre», with its year when it isn't this year's («Enero 2028»). */
export function monthLabel(month: string, today: string): string {
  const name = MONTHS_LONG[Number(month.slice(5, 7)) - 1] ?? month;
  return capital(month.slice(0, 4) === today.slice(0, 4) ? name : `${name} ${month.slice(0, 4)}`);
}

const WEEKDAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const dayNumber = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86_400_000;

/** How many days from `today` to `day`, both `YYYY-MM-DD`: negative in the past. */
export const daysFrom = (today: string, day: string) => dayNumber(day) - dayNumber(today);

/** A day as a task's row says it: «hoy», «mañana», «ayer», «vie 20» this coming week, else «9 ene». */
export function dayLabel(day: string, today: string): string {
  const d = daysFrom(today, day);
  if (d === 0) return 'hoy';
  if (d === 1) return 'mañana';
  if (d === -1) return 'ayer';
  if (d > 1 && d < 7) return `${WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()]} ${Number(day.slice(8, 10))}`;
  return shortDate(day);
}

/** The strip: «Todo» (`id` null), then each open milestone with its month and progress. */
export interface StripItem {
  id: string | null;
  month: string;
  title: string;
  progress: { done: number; total: number } | null;
}

export function planStrip(plan: Plan, today: string): StripItem[] {
  return [
    { id: null, month: 'Todo', title: 'Próximos meses', progress: null },
    ...stripMilestones(plan.milestones).map((m) => ({ id: m.id, month: monthLabel(m.month, today), title: m.title, progress: milestoneProgress(plan.tasks, m.id) })),
  ];
}

/** The strip's filter: a milestone still on the strip, else «Todo» (a milestone closed or gone leaves it). */
export function stripFilter(plan: Plan, wanted: string | null): string | null {
  return wanted && stripMilestones(plan.milestones).some((m) => m.id === wanted) ? wanted : null;
}

/** When a milestone should be done: «Antes del 24 dic», else its month («Diciembre»). */
export function milestoneWhen(m: Pick<PlanMilestone, 'due' | 'month'>, today: string): string {
  return m.due ? `Antes del ${shortDate(m.due)}` : monthLabel(m.month, today);
}

/** The line under the strip when a milestone is picked. */
export interface MilestoneFocus {
  milestone: PlanMilestone;
  when: string;
  count: string;
  /** Done of all, 0 to 1. */
  part: number;
  /** Dirección's line on it, when she wrote one. */
  note: string | null;
}

export function milestoneFocus(plan: Plan, id: string | null, today: string): MilestoneFocus | null {
  const milestone = id ? plan.milestones.find((m) => m.id === id) : undefined;
  if (!milestone) return null;
  const { done, total } = milestoneProgress(plan.tasks, milestone.id);
  return { milestone, when: milestoneWhen(milestone, today), count: `${done} de ${total} hechas`, part: total ? done / total : 0, note: milestone.note };
}

// Who does a task -------------------------------------------------------------------------------------

/** A task's owner as the screens draw it: a ghost and the agent's name, or a person's face and name. */
export type OwnerLook =
  | { kind: 'agent'; name: string; ghost: GhostId; agentId: string | null }
  | { kind: 'person'; name: string; userId: string | null };

const slugName = (slug: string) => capital(slug.replace(/-/g, ' '));

export function ownerLook(owner: PlanOwner | null, agents: readonly Agent[], members: readonly OrgMember[]): OwnerLook | null {
  if (!owner) return null;
  if (owner.kind === 'agent') {
    const agent = owner.agentId ? agents.find((a) => a.id === owner.agentId) : undefined;
    return { kind: 'agent', name: agent?.name ?? slugName(owner.slug), ghost: agent && isGhostId(agent.ghost) ? agent.ghost : 'base', agentId: owner.agentId };
  }
  const member = owner.userId ? members.find((m) => m.userId === owner.userId) : undefined;
  return { kind: 'person', name: member?.displayName ?? owner.name, userId: owner.userId };
}

/** One choice of «Quién la hace»: a person or an agent the person may talk to. */
export interface OwnerChoice {
  key: string;
  label: string;
  input: PlanOwnerInput;
  look: OwnerLook;
}

/** A stable key for an owner, whatever its shape: what the picker compares. */
export function ownerKey(o: PlanOwner | PlanOwnerInput | null | undefined): string | null {
  if (!o) return null;
  if (o.kind === 'agent') return o.agentId ? `agent:${o.agentId}` : `agent-slug:${'slug' in o ? o.slug : ''}`;
  return o.userId ? `person:${o.userId}` : `person-name:${'name' in o ? o.name : ''}`;
}

/**
 * «Quién la hace», people and agents in one list: you first («Yo»), the others by name, then the agents you may
 * talk to (giving a task to an agent takes being able to talk to it, roadmap.md), the main agent first.
 */
export function ownerChoices(me: string | null, members: readonly OrgMember[], agents: readonly Agent[], levels: Readonly<Record<string, AgentLevel>>): OwnerChoice[] {
  const person = (m: OrgMember, label: string): OwnerChoice => ({
    key: `person:${m.userId}`,
    label,
    input: { kind: 'person', userId: m.userId },
    look: { kind: 'person', name: m.displayName, userId: m.userId },
  });
  const mine = members.filter((m) => m.userId === me).map((m) => person(m, 'Yo'));
  const others = members
    .filter((m) => m.userId !== me)
    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'es'))
    .map((m) => person(m, m.displayName));
  const talkable = agents
    .filter((a) => levels[a.id] === 'talk')
    .sort((a, b) => Number(b.isMain) - Number(a.isMain) || a.name.localeCompare(b.name, 'es'))
    .map(
      (a): OwnerChoice => ({
        key: `agent:${a.id}`,
        label: a.name,
        input: { kind: 'agent', agentId: a.id },
        look: { kind: 'agent', name: a.name, ghost: isGhostId(a.ghost) ? a.ghost : 'base', agentId: a.id },
      }),
    );
  return [...mine, ...others, ...talkable];
}

/**
 * Who was picked in «Quién la hace», as a task names its owner, to show it before the engine has written it. The app
 * doesn't know an agent's folder, so its name stands in for it: only an agent that is gone is shown by it.
 */
export function pickedOwner(choice: OwnerChoice | null): PlanOwner | null {
  if (!choice) return null;
  const { input, look } = choice;
  return input.kind === 'agent' ? { kind: 'agent', agentId: input.agentId, slug: look.name } : { kind: 'person', userId: input.userId, name: look.name };
}

/** An owner as the engine takes it back; null when it is no one the plan can name by id any more. */
export function ownerInput(owner: PlanOwner | null): PlanOwnerInput | null {
  if (!owner) return null;
  if (owner.kind === 'agent') return owner.agentId ? { kind: 'agent', agentId: owner.agentId } : null;
  return owner.userId ? { kind: 'person', userId: owner.userId } : null;
}

// What a task's row says on its right ---------------------------------------------------------------

/** What the app knows of the agents right now: who is at work, and how many decisions each has open for you. */
export interface AgentsNow {
  working: ReadonlySet<string>;
  waiting: Readonly<Record<string, number>>;
}

/**
 * «Te espera» (orange), «Trabajando» (violet), a passed day (red), where a mirrored task's code is («En develop»),
 * or the task's day: the most pressing first.
 */
export type TaskSignal = { kind: 'waiting' } | { kind: 'working' } | { kind: 'late'; text: string } | { kind: 'phase'; text: string } | { kind: 'day'; text: string } | null;

/** A task past its day (plan-tab-v2.md, «Vencida»): a due day before today, on a task that isn't done. Worked out here, not kept. */
export const isOverdue = (task: Pick<PlanTask, 'state' | 'due'>, today: string) => task.state !== 'done' && task.due !== null && task.due < today;

/**
 * What the right of a task's row says. An agent's open task waits on you while the agent has a decision open,
 * and is being worked on while the agent is at work; only a task the agent has taken up says so (in progress,
 * or one it was told about), so an agent at work on one thing doesn't light up all its tasks. Otherwise the day
 * it is for once that has passed, said as late; where its code is, for a mirrored task that isn't done; or its
 * day: the one it was done, or the one it is for.
 */
export function taskSignal(task: PlanTask, now: AgentsNow, today: string): TaskSignal {
  const agentId = takenUpBy(task);
  if (agentId) {
    if ((now.waiting[agentId] ?? 0) > 0) return { kind: 'waiting' };
    if (now.working.has(agentId)) return { kind: 'working' };
  }
  const day = task.state === 'done' ? task.done : task.due;
  const late = isOverdue(task, today);
  if (!late && task.state !== 'done' && task.phase) return { kind: 'phase', text: `En ${task.phase}` };
  if (!day) return null;
  return { kind: late ? 'late' : 'day', text: dayLabel(day, today) };
}

/** The agent that has taken this task up (in progress, or told about it), whose state the task then shows. */
export function takenUpBy(task: PlanTask): string | null {
  if (task.owner?.kind !== 'agent' || !task.owner.agentId) return null;
  return task.state === 'doing' || (task.state === 'todo' && task.agentToldAt !== null) ? task.owner.agentId : null;
}

export const SIGNAL_WORDS = { waiting: 'Te espera', working: 'Trabajando' } as const;

// Dirección's proposals -------------------------------------------------------------------------------

/** The proposals under the strip's filter: all of them for «Todo», a milestone's own tasks for a milestone. */
export function proposalsUnder(plan: Plan, filter: string | null): { tasks: PlanTask[]; milestones: PlanMilestone[] } {
  const all = planProposals(plan);
  if (filter === null) return all;
  return { tasks: all.tasks.filter((t) => t.milestone === filter), milestones: [] };
}

/** Who proposes what waits in «Revisar»: one name when they are all theirs, else none. */
export function proposer(items: readonly { proposedBy: string | null }[]): string | null {
  const names = new Set(items.map((i) => i.proposedBy ?? ''));
  const [only] = [...names];
  return names.size === 1 && only ? only : null;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The card's title: «Dirección propone 2 tareas», «Jaime propone 1 hito y 3 tareas». */
export function proposalsTitle(p: { tasks: readonly PlanTask[]; milestones: readonly PlanMilestone[] }): string {
  const parts = [p.milestones.length ? count(p.milestones.length, 'hito', 'hitos') : null, p.tasks.length ? count(p.tasks.length, 'tarea', 'tareas') : null].filter(Boolean).join(' y ');
  const who = proposer([...p.milestones, ...p.tasks]);
  return who ? `${who} propone ${parts}` : `Propuestas: ${parts}`;
}

/** Where a proposal came from, in one line: «Del audio de Álvaro · ayer», «De Trello, traído por Jaime · 18 dic». */
export function originLine(origin: PlanOrigin | null, today: string): string | null {
  if (!origin) return null;
  const when = origin.date ? ` · ${dayLabel(origin.date, today)}` : '';
  const by = origin.by;
  switch (origin.kind) {
    case 'audio':
      return `${by ? `Del audio de ${by}` : 'De un audio'}${when}`;
    case 'message':
      return `${by ? `Del mensaje de ${by}` : 'De un mensaje'}${when}`;
    case 'trello':
      return `De Trello${by ? `, traído por ${by}` : ''}${when}`;
    case 'app':
      return `${by ? `Escrita por ${by}` : 'Escrita'} en la app${when}`;
  }
}

/** What came from one place (a voice note, a message, a Trello import), as «Revisar» groups it. */
export interface ProposalGroup {
  key: string;
  line: string | null;
  milestones: PlanMilestone[];
  tasks: PlanTask[];
}

const originKey = (o: PlanOrigin | null) => (!o ? 'none' : o.messageId ? `message:${o.messageId}` : `${o.kind}:${o.by ?? ''}:${o.date ?? ''}`);

/** The proposals grouped by what they came from, the newest first; a group's milestones before its tasks. */
export function proposalGroups(plan: Plan, today: string): ProposalGroup[] {
  const { tasks, milestones } = planProposals(plan);
  const groups = new Map<string, ProposalGroup & { date: string }>();
  const groupOf = (origin: PlanOrigin | null) => {
    const key = originKey(origin);
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, line: originLine(origin, today), milestones: [], tasks: [], date: origin?.date ?? '' }));
    return g;
  };
  for (const m of milestones) groupOf(m.origin).milestones.push(m);
  for (const t of tasks) groupOf(t.origin).tasks.push(t);
  return [...groups.values()].sort((a, b) => b.date.localeCompare(a.date)).map(({ date: _date, ...g }) => g);
}

/** The plan a task mirrors, as its repo and the plan's name: where its file is depends on the source's plans folder. */
export const planSourceLine = ({ repo, plan }: PlanTaskSource): string => `${repo} · ${plan}`;

/** A line of a mirrored task's «Historia», and where on GitHub a tap takes it, for a commit or a pull request. */
export interface HistoryLine {
  key: string;
  text: string;
  url: string | null;
}

/**
 * What happened to a mirrored task, in order: written down, its agent told, each commit of its plan (oldest first,
 * with the day it arrived at the source's environment once it has), the pull requests still open (a closed one
 * was merged, so its commit says it, or dropped) and done. `agent` is the name of the agent that has it, if one does.
 */
export function taskHistory(task: PlanTask, agent: string | null, evidence: CodeEvidence, today: string): HistoryLine[] {
  if (!task.source) return [];
  const repo = `https://github.com/${task.source.repo}`;
  const dayOf = (instant: string) => dayLabel(todayIso(new Date(instant)), today);
  const said = (key: string, text: string): HistoryLine => ({ key, text, url: null });
  return [
    ...(task.created ? [said('created', `Creada, ${dayLabel(task.created, today)}`)] : []),
    ...(agent && task.agentToldAt ? [said('told', `${agent} empieza, ${dayOf(task.agentToldAt)}`)] : []),
    ...[...evidence.commits].reverse().map(({ sha, pr, committedAt, reachedAt }) => {
      const on = [evidence.branch, dayOf(committedAt)].filter(Boolean).join(', ');
      const arrived = reachedAt ? ` → ${evidence.doneEnv}, ${dayOf(reachedAt)}` : '';
      return { key: sha, text: `${pr === null ? sha.slice(0, 7) : `PR #${pr}`} · ${on}${arrived}`, url: pr === null ? `${repo}/commit/${sha}` : `${repo}/pull/${pr}` };
    }),
    ...evidence.pulls
      .filter((p) => p.open)
      .sort((a, b) => a.number - b.number)
      .map((p) => ({ key: `pull-${p.number}`, text: `PR #${p.number} abierto`, url: `${repo}/pull/${p.number}` })),
    ...(task.state === 'done' && task.done ? [said('done', `Hecha, ${dayLabel(task.done, today)}`)] : []),
  ];
}

/** A key for a proposal in «Revisar»'s ticks: tasks and milestones may share an id. */
export const proposalKey = (kind: 'task' | 'milestone', id: string) => `${kind}:${id}`;

/** What a proposal comes ticked with: all but those with a doubt. */
export function initialTicks(plan: Plan): Set<string> {
  const { tasks, milestones } = planProposals(plan);
  return new Set([...milestones.filter((m) => !m.doubt).map((m) => proposalKey('milestone', m.id)), ...tasks.filter((t) => !t.doubt).map((t) => proposalKey('task', t.id))]);
}

/** A proposed task's owner, milestone or day as the person changed them before saving. */
export interface ProposalEdit {
  owner?: PlanOwnerInput | null;
  milestone?: string | null;
  due?: string | null;
}

/**
 * The milestone a proposed task will go to: the one chosen, unless it is a proposed milestone left unticked,
 * which is discarded with the rest (the engine refuses a task going to one).
 */
export function proposalMilestone(plan: Plan, task: PlanTask, edit: ProposalEdit | undefined, ticks: ReadonlySet<string>): string | null {
  const id = edit && 'milestone' in edit ? (edit.milestone ?? null) : task.milestone;
  if (!id) return null;
  const m = plan.milestones.find((x) => x.id === id);
  if (m?.proposal && !ticks.has(proposalKey('milestone', m.id))) return null;
  return id;
}

/** «Guardar N»: what is ticked is accepted, with the person's changes; what isn't is discarded. */
export function proposalAnswer(plan: Plan, ticks: ReadonlySet<string>, edits: Readonly<Record<string, ProposalEdit>>): PlanProposalAnswer {
  const { tasks, milestones } = planProposals(plan);
  const on = (kind: 'task' | 'milestone', id: string) => ticks.has(proposalKey(kind, id));
  const accept = tasks
    .filter((t) => on('task', t.id))
    .map((t) => {
      const edit = edits[t.id] ?? {};
      const milestone = proposalMilestone(plan, t, edit, ticks);
      return {
        id: t.id,
        ...('owner' in edit ? { owner: edit.owner ?? null } : {}),
        ...(milestone !== t.milestone ? { milestone } : {}),
        ...('due' in edit ? { due: edit.due ?? null } : {}),
      };
    });
  return {
    accept,
    discard: tasks.filter((t) => !on('task', t.id)).map((t) => t.id),
    acceptMilestones: milestones.filter((m) => on('milestone', m.id)).map((m) => m.id),
    discardMilestones: milestones.filter((m) => !on('milestone', m.id)).map((m) => m.id),
  };
}

/**
 * The answer as the engine takes it: at most `PLAN_LIMITS.batch` ids a call (a Trello board brings up to 300).
 * The milestones go first, so a task accepted later goes to a milestone already accepted, and one going to a
 * discarded milestone has lost it already (the engine clears them). Each part is its own commit: if one fails,
 * the ones before it are made, and what is left is still there to review.
 */
export function proposalAnswerParts(answer: PlanProposalAnswer, size: number = PLAN_LIMITS.batch): PlanProposalAnswer[] {
  const KINDS = ['acceptMilestones', 'discardMilestones', 'accept', 'discard'] as const;
  const items = KINDS.flatMap((kind) => ((answer[kind] ?? []) as unknown[]).map((value) => ({ kind, value })));
  const parts: PlanProposalAnswer[] = [];
  for (let i = 0; i < items.length; i += size) {
    const part: Required<PlanProposalAnswer> = { accept: [], discard: [], acceptMilestones: [], discardMilestones: [] };
    for (const { kind, value } of items.slice(i, i + size)) (part[kind] as unknown[]).push(value);
    parts.push(part);
  }
  return parts;
}

/** The main button of «Revisar». */
export function saveLabel(ticked: number): string {
  return ticked === 0 ? 'Descartarlas todas' : `Guardar ${ticked}`;
}

// The engine's answers ----------------------------------------------------------------------------

/** The organisation has no record this engine reaches, or the engine has no plan: nothing can be written. */
export const planUnreachable = (e: unknown) => e instanceof EngineError && (e.code === 'no_record' || e.code === 'plan_off');

/**
 * The plan's refusals written for a person (PlanRefusal in apps/engine/src/plan.ts): each says what happened and
 * what to do («No puedes darle tareas a Marketing: …»). Its input checks (`bad_request`, `invalid`) and a file it
 * can't read (`unreadable`) carry English and paths, so they are said as every screen says an error.
 */
const PLAN_REFUSALS = new Set([
  'not_allowed',
  'not_found',
  'not_yours',
  'no_agent',
  'no_member',
  'agent_without_folder',
  'no_milestone',
  'proposal_gone',
  'not_a_proposal',
  'record_moved',
  'bad_id',
  'not_trello',
  'too_many',
  'empty',
]);

/** A failed write, in words a person can act on: the plan's own refusal as it is, anything else as every screen does. */
export function planErrorText(e: unknown): string {
  if (e instanceof EngineError && PLAN_REFUSALS.has(e.code)) return e.message;
  return describeError(e).text;
}

/** What the screens say when nothing can be written. */
export const UNREACHABLE = {
  title: 'El plan no se puede cambiar ahora',
  body: 'El plan vive en el registro de la empresa, y desde aquí no llegamos a él. Lo que ya está lo sigues viendo.',
} as const;

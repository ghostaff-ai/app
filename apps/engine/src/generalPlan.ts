// What people agreed to do in General, as Dirección's proposals for the plan (docs/plans/ongoing/roadmap.md, PR 3,
// «From General»).
//
// Once a day of General has its summary (generalDigest.ts), the tick reads that day's messages once more, voice
// notes' transcripts included, with the organisation's own AI accounts (writeOnce, as the summary), and asks what the
// people agreed to do: tasks, each with the message it came from, the owner, milestone and day only when said, and
// `duda` when it was said loosely; and milestones only when clearly stated. The engine checks the answer
// (readAgreed: nothing it can't trace to a message, at most MAX_PER_DAY) and writes it through plan.ts's
// `proposePlan`, signed by the main agent: proposals a person accepts in «Revisar», never tasks.
//
// A day is read once: claimed in `general_digests.plan_read_at` just before the call. Only a day no account could
// read is given back, for a later tick, nothing spent; one whose answer was unreadable or whose write failed is not
// read again. A day with nothing said (the summary's NOTHING) is never read; one of an organisation without a record
// this engine reaches, or without a main agent with a folder, is marked read without a call. A failure before the
// call leaves the day for the next tick.

import { type ChatMessage, isPlanDay, isPlanMonth, isVoicePart, PLAN_LIMITS, type Plan } from '@ghostaff/shared';
import { isMainAgent } from '@ghostaff/shared/services';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AiUse, ChatDeps, ChatStore } from './chat';
import { bodyOf, jsonIn, madridDayStart, writeOnce } from './context';
import { CATCH_UP_DAYS, dayName, type GeneralStore, madridToday, NOTHING } from './generalDigest';
import { log } from './log';
import { fold, proposePlan, type ProposedMilestone, type ProposedTask } from './plan';
import type { AgentPlanDeps } from './planTools';
import type { RecordRepo } from './recordSync';

/** The most proposals one day of General brings. */
export const MAX_PER_DAY = 10;
/** Days one tick reads at most, of the ones it lists. */
export const PLAN_DAYS_PER_TICK = 3;
const DUE_LISTED = 30;
/** The plan's open tasks the reader is shown, not to propose them again. */
const KNOWN_TASKS = 80;

export interface GeneralPlanStore {
  /** Summarised days since `since` (YYYY-MM-DD) with something said and not read for the plan yet, oldest first. */
  due(since: string, limit: number): Promise<Array<{ orgId: string; day: string }>>;
  /** Claims the day in one statement: false when another got there first. */
  claim(orgId: string, day: string): Promise<boolean>;
  /** Gives the day back for the next tick: nothing was spent on it. */
  release(orgId: string, day: string): Promise<void>;
}

export type GeneralPlanDeps = Pick<ChatDeps, 'writerFor' | 'costOf'> & {
  chat: Pick<ChatStore, 'aiAccounts' | 'recordAiUse' | 'orgAgents'>;
  general: Pick<GeneralStore, 'chatOf' | 'messagesBetween'>;
  store: GeneralPlanStore;
  plan: AgentPlanDeps;
  repoFor(orgId: string): Promise<RecordRepo | null>;
  now?: () => Date;
};

const shiftDay = (day: string, by: number) => new Date(Date.parse(`${day}T00:00:00Z`) + by * 86_400_000).toISOString().slice(0, 10);

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

export const AGREED_SYSTEM = [
  'Lees lo que hablaron un día las personas de una organización en General, su chat interno (casi siempre notas de voz transcritas), y sacas lo que acordaron hacer, para proponerlo en el plan de la organización. Una persona revisará cada propuesta antes de que entre en el plan.',
  '- Una tarea es algo concreto que alguien dijo que va a hacer o que hay que hacer. No lo es una idea al aire, una opinión, una pregunta, una queja ni algo ya hecho.',
  '- Si se dijo sin seguridad («igual deberíamos», «a lo mejor», «no sé si»), inclúyela con `duda`: en pocas palabras, por qué no es seguro.',
  '- Un hito es una meta con un mes («Android en la tienda», 2026-12). Propón uno solo si se dijo claramente.',
  '- `quien`: el nombre de quien la hará, solo si se dijo. `fecha` (YYYY-MM-DD): solo si se dijo un día; calcúlalo desde el día de la conversación. `hito`: el id de uno de los hitos que te doy, o el título de uno de los que propones, solo si encaja claramente.',
  '- `mensaje`: el número del mensaje de donde sale. Títulos cortos, en español, empezando por un verbo.',
  `- No propongas lo que ya está en el plan. Como mucho ${MAX_PER_DAY} en total, lo más claro primero.`,
  'Contesta solo con un JSON, sin nada más: {"hitos": [{"titulo": "", "mes": "YYYY-MM", "para": null, "mensaje": 1, "duda": null}], "tareas": [{"titulo": "", "quien": null, "hito": null, "fecha": null, "mensaje": 1, "duda": null}]}. Si no se acordó nada, las dos listas vacías.',
].join('\n');

/** The messages the reader is shown, numbered from 1: what a proposal's `mensaje` names. */
export function readableMessages(messages: ChatMessage[]): ChatMessage[] {
  return messages.filter((m) => !(m.authorKind === 'agent' && m.state === 'working') && bodyOf(m));
}

/** The one turn the reader reads: the day's messages, numbered, and the plan as it is. Pure. */
export function agreedPrompt(day: string, messages: ChatMessage[], plan: Plan): string {
  const time = (iso: string) => new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  const lines = messages.map((m, i) => `#${i + 1} ${m.authorName} (${time(m.createdAt)}${m.parts.some(isVoicePart) ? ', nota de voz' : ''}): ${bodyOf(m)}`);
  const milestones = plan.milestones.filter((m) => !m.closed);
  const tasks = plan.tasks.filter((t) => t.state !== 'done').slice(0, KNOWN_TASKS);
  return [
    `Lo que se habló en General el ${dayName(day)} (${day}), en orden:`,
    '<general>',
    lines.join('\n\n'),
    '</general>',
    '',
    milestones.length ? `Los hitos abiertos del plan (id: título, mes):\n${milestones.map((m) => `- ${m.id}: ${m.title}, ${m.month}${m.proposal ? ' (propuesto)' : ''}`).join('\n')}` : 'El plan no tiene hitos abiertos.',
    tasks.length ? `Las tareas que ya están en el plan, o propuestas:\n${tasks.map((t) => `- ${t.title}`).join('\n')}` : 'El plan no tiene tareas abiertas.',
    '',
    '¿Qué acordaron hacer? Contesta solo con el JSON.',
  ].join('\n');
}

/** What the reader's answer is checked against. */
export interface AgreedContext {
  day: string;
  /** The messages as numbered in the prompt. */
  messages: ChatMessage[];
  plan: Plan;
  /** The organisation's agents: a `quien` that names one gives it to that agent, unless a member has that name too. */
  agents: Array<{ slug?: string | null; name: string }>;
  /** The members' display names. */
  members?: string[];
}

const text = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const s = oneLine(v);
  return s && s.length <= max ? s : null;
};
const loose = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const s = oneLine(v);
  return s ? s.slice(0, max) : null;
};

/**
 * The proposals in the reader's answer, or `unreadable` when it isn't one. Each comes from a message the reader was
 * shown, or is dropped; one with a field it can't use keeps the rest without it; none repeats what the plan has. At
 * most MAX_PER_DAY, milestones first. Pure.
 */
export function readAgreed(answer: string, ctx: AgreedContext): { milestones: ProposedMilestone[]; tasks: ProposedTask[] } | 'unreadable' {
  const said = jsonIn(answer);
  if (!said) return 'unreadable';
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)) : []);
  const origin = (n: unknown) => {
    const m = typeof n === 'number' && Number.isInteger(n) ? ctx.messages[n - 1] : undefined;
    return m ? { kind: m.parts.some(isVoicePart) ? ('audio' as const) : ('message' as const), messageId: m.id, by: m.authorName.slice(0, PLAN_LIMITS.name), date: ctx.day } : null;
  };

  const knownMilestones = new Map(ctx.plan.milestones.filter((m) => !m.closed).map((m) => [fold(m.title), m.id]));
  const ids = new Set(ctx.plan.milestones.filter((m) => !m.closed).map((m) => m.id));
  const milestones: ProposedMilestone[] = [];
  for (const m of list(said.hitos)) {
    const title = text(m.titulo, PLAN_LIMITS.milestoneTitle);
    const from = origin(m.mensaje);
    if (!title || !from || !isPlanMonth(m.mes) || knownMilestones.has(fold(title)) || milestones.some((x) => fold(x.title) === fold(title))) continue;
    milestones.push({ title, month: m.mes, due: isPlanDay(m.para) ? m.para : null, doubt: loose(m.duda, PLAN_LIMITS.doubt), origin: from });
  }
  milestones.splice(MAX_PER_DAY);

  const newTitles = new Map(milestones.map((m) => [fold(m.title), m.title]));
  // A name a member and an agent share is the member's: a person is who agrees to do things in General.
  const people = new Set((ctx.members ?? []).map(fold));
  const agents = new Map(ctx.agents.flatMap((a) => (a.slug ? [[fold(a.name), a.slug] as const, [fold(a.slug), a.slug] as const] : [])).filter(([name]) => !people.has(name)));
  const knownTasks = new Set(ctx.plan.tasks.filter((t) => t.state !== 'done').map((t) => fold(t.title)));
  const tasks: ProposedTask[] = [];
  for (const t of list(said.tareas)) {
    const title = text(t.titulo, PLAN_LIMITS.taskTitle);
    const from = origin(t.mensaje);
    if (!title || !from || knownTasks.has(fold(title)) || tasks.some((x) => fold(x.title) === fold(title))) continue;
    const who = text(t.quien, PLAN_LIMITS.name);
    const slug = who ? agents.get(fold(who)) : undefined;
    const hito = typeof t.hito === 'string' ? t.hito.trim() : '';
    // A milestone the plan has (by id or title), or one proposed here (by title); anything else, none.
    const milestone = !hito ? null : ids.has(hito) ? hito : (knownMilestones.get(fold(hito)) ?? newTitles.get(fold(hito)) ?? null);
    tasks.push({
      title,
      owner: slug ? { kind: 'agent', slug } : who ? { kind: 'person', name: who } : null,
      milestone,
      due: isPlanDay(t.fecha) ? t.fecha : null,
      doubt: loose(t.duda, PLAN_LIMITS.doubt),
      origin: from,
    });
  }
  tasks.splice(MAX_PER_DAY - milestones.length);
  return { milestones, tasks };
}

/**
 * The tick's part: reads the summarised days of General not read yet, oldest first, at most PLAN_DAYS_PER_TICK, and
 * proposes what was agreed in each. Returns how many proposals it wrote. A day that fails is logged and not read again.
 */
export async function proposeFromGeneral(deps: GeneralPlanDeps): Promise<number> {
  const today = madridToday(deps.now ? deps.now() : new Date());
  // More than it reads: a day given back (no account could read it) stays first, and must not hold the others back.
  const due = await deps.store.due(shiftDay(today, -CATCH_UP_DAYS), DUE_LISTED);
  let written = 0;
  let read = 0;
  for (const d of due) {
    if (read >= PLAN_DAYS_PER_TICK) break;
    try {
      const done = await proposeDay(deps, d.orgId, d.day);
      if (done.read) read += 1;
      written += done.proposed;
    } catch (e) {
      log.error('engine.general.plan.failed', { orgId: d.orgId, day: d.day, error: e });
    }
  }
  return written;
}

/** What one day came to: whether the model read it, and the proposals written. */
interface DayDone {
  read: boolean;
  proposed: number;
}

async function proposeDay(deps: GeneralPlanDeps, orgId: string, day: string): Promise<DayDone> {
  const none: DayDone = { read: false, proposed: 0 };
  // What makes reading it pointless is settled for good: the day is marked read. A failure to find out throws, and
  // leaves it for the next tick, nothing spent.
  const skip = async (reason: string): Promise<DayDone> => {
    if (await deps.store.claim(orgId, day)) log.info('engine.general.plan.skipped', { orgId, day, reason });
    return none;
  };
  const agents = await deps.chat.orgAgents(orgId);
  const main = agents.find((a) => isMainAgent(a) && a.slug);
  if (!main?.slug) return skip('no main agent with a folder');
  const repo = await deps.repoFor(orgId);
  if (!repo) return skip('no record');
  const threadId = await deps.general.chatOf(orgId);
  if (!threadId) return skip('no General');
  const messages = readableMessages(await deps.general.messagesBetween(threadId, madridDayStart(day), madridDayStart(shiftDay(day, 1))));
  if (!messages.length) return skip('nothing said');
  const [plan, members] = await Promise.all([deps.plan.read(orgId), deps.plan.store.planMembers(orgId)]);
  // Claimed just before it spends: from here on the day is never read again, whatever happens.
  if (!(await deps.store.claim(orgId, day))) return none;
  let spent = false;
  const chat = {
    aiAccounts: deps.chat.aiAccounts.bind(deps.chat),
    recordAiUse: (use: AiUse) => {
      if (use.outcome === 'ok') spent = true;
      return deps.chat.recordAiUse(use);
    },
  };
  const answer = await writeOnce({ ...deps, chat }, { orgId, agentId: null }, AGREED_SYSTEM, agreedPrompt(day, messages, plan));
  if (!answer) {
    if (spent) {
      log.warn('engine.general.plan.unreadable', { orgId, day, reason: 'an empty answer' });
      return { read: true, proposed: 0 };
    }
    // No account could read it: nothing spent, so a later tick tries again.
    await deps.store.release(orgId, day);
    return none;
  }
  const agreed = readAgreed(answer, { day, messages, plan, agents, members: members.map((m) => m.name) });
  if (agreed === 'unreadable') {
    log.warn('engine.general.plan.unreadable', { orgId, day, reason: 'no JSON' });
    return { read: true, proposed: 0 };
  }
  const count = agreed.milestones.length + agreed.tasks.length;
  if (count) {
    await proposePlan(deps.plan, repo, { orgId, agentId: main.id, slug: main.slug, name: main.name }, agreed);
    log.info('engine.general.plan.proposed', { orgId, day, milestones: agreed.milestones.length, tasks: agreed.tasks.length });
  } else log.info('engine.general.plan.nothing', { orgId, day });
  return { read: true, proposed: count };
}

/** The store over Supabase with the service role (general_digests.plan_read_at). */
export function supabaseGeneralPlanStore(admin: SupabaseClient): GeneralPlanStore {
  return {
    async due(since, limit) {
      const { data, error } = await admin
        .from('general_digests')
        .select('org_id, day')
        .is('plan_read_at', null)
        .neq('summary', NOTHING)
        .gte('day', since)
        .order('day')
        .limit(limit)
        .returns<Array<{ org_id: string; day: string }>>();
      if (error) throw error;
      return (data ?? []).map((r) => ({ orgId: r.org_id, day: r.day }));
    },
    async claim(orgId, day) {
      const { data, error } = await admin
        .from('general_digests')
        .update({ plan_read_at: new Date().toISOString() })
        .eq('org_id', orgId)
        .eq('day', day)
        .is('plan_read_at', null)
        .select('day')
        .returns<{ day: string }[]>();
      if (error) throw error;
      return (data ?? []).length > 0;
    },
    async release(orgId, day) {
      const { error } = await admin.from('general_digests').update({ plan_read_at: null }).eq('org_id', orgId).eq('day', day);
      if (error) throw error;
    },
  };
}

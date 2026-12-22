// Waking a chat agent when a decision it asked is answered (docs/plans/ongoing/decision-model.md, «Open»).
//
// A decision an agent asked with `pedir_decision` (decisionAsks.ts) points at the message it was asked in
// (`origin_message`). Once it is answered and the answer is in the record (`written_back_at`: from then on the
// person can no longer take it back), the tick gives the agent one turn of its own in that chat, to go on with what
// depended on it. Whatever the path of the answer (the deck, the card in the chat, the record itself), the
// decision is claimed once (`agent_woken_at`, set in one statement), so each answer wakes its agent at most once.

import type { SupabaseClient } from '@supabase/supabase-js';
import { tellsNothing } from '@ghostaff/shared/services';
import { readLevels } from './autonomy';
import { type ChatDeps, type ChatThreadHead, speakUnasked } from './chat';
import { briefOf, type DecisionBrief, decisionLine } from './decisionAsks';
import { log, nameOnly } from './log';
import { delegateRun, NOTHING_NEW } from './runner';
import { step } from './tools';

/** A decision answered in the record whose agent has not been told yet. */
export interface AnsweredDecision {
  id: string;
  agentId: string;
  /** The conversation the agent asked it in. */
  threadId: string;
  /** That conversation is a helper's of the agent: it asked while handling what the helper needed (bossWakes.ts). */
  helperChat: boolean;
  brief: DecisionBrief;
  /** Answered with a yes: its pick, or its text signed. */
  yes: boolean;
  /** Who answered it from the app; null when it was answered in the record. */
  answeredBy: string | null;
  /** The person whose message the agent was answering when it asked; in its helper's chat, the one it acts for: its chain's top. */
  askedBy: string | null;
}

export interface DecisionWakeStore {
  /** Answered decisions an agent asked in a chat, oldest answer first, not yet claimed. */
  due(limit: number): Promise<AnsweredDecision[]>;
  /** Claims them in one statement; returns the ids this call claimed (none when another got there first). */
  claim(ids: string[]): Promise<string[]>;
}

/** Decisions one tick looks at. */
const BATCH = 50;
const STEP = step('Retomando', 'decision');

/**
 * The engine's words to the agent: what was answered, and to go on with it. `mayBeDone`: an owner chose how much it
 * decides alone in something (autonomy.ts), so it may have acted without waiting, whatever the level is by now.
 * `handed`: what Ghostaff already did with a yes to work or a rule of its weekly review (handOver).
 */
export function wakeLine(briefs: DecisionBrief[], mayBeDone: boolean, handed: string[] = []): string {
  const answered = briefs.map((b) => decisionLine(b, 'mine', b.question)).join(' ');
  return (
    `[Ghostaff: acaban de responder a lo que pediste${briefs.every((b) => b.toDo) ? '' : ' decidir'}. ${answered} ` +
    (mayBeDone ? 'Si ya lo hiciste sin esperar, porque ahí decides tú, no lo repitas con un OK: ya está hecho; con un no, páralo o deshaz lo que aún puedas. Si no lo habías hecho: ' : '') +
    `${mayBeDone ? 'sigue' : 'Sigue'} ahora con lo que dependía de esa respuesta, sin repetirla: hazlo si puedes, o di en una o dos frases qué vas a hacer y cuándo. ` +
    (briefs.some((b) => b.answer?.inWords)
      ? 'Si te respondieron con sus palabras, esas palabras son la respuesta: haz lo que dicen; solo si aún falta algo que esa persona decide, pide otra decisión, más concreta. '
      : '') +
    (handed.length ? `${handed.join(' ')} De eso no hagas nada más: cuéntalo en una frase. ` : '') +
    `Si no queda nada que hacer ni que decir, contesta exactamente ${NOTHING_NEW}.]`
  );
}

/**
 * On the tick: one turn for each agent whose decisions were answered, in the chat it asked them in, as the person who
 * answered (or, answered in the record, as the person it was talking to), while they can still talk there. A busy
 * chat is tried again on the next tick; a decision that can wake nobody is claimed and passed over. Returns the turns
 * written.
 */
export async function wakeAnswered(deps: ChatDeps, store: DecisionWakeStore): Promise<number> {
  const groups = new Map<string, AnsweredDecision[]>();
  for (const d of await store.due(BATCH)) {
    const key = `${d.threadId}/${d.agentId}`;
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  let woken = 0;
  for (const group of groups.values()) {
    try {
      if (await wake(deps, store, group)) woken += 1;
    } catch (e) {
      log.error('engine.decision.wake.failed', { decisionIds: group.map((d) => d.id), error: e });
    }
  }
  return woken;
}

/** What an answered decision of the weekly review gives an agent (workProposals.ts), with the agent it is for. */
interface Mandated {
  decision: AnsweredDecision;
  to: string;
  /** The piece of work; null for a rule, which the agent's runs are told by themselves. */
  brief: string | null;
}

/** Those of `group` answered with a yes that give an agent something. */
async function mandatesOf(deps: ChatDeps, group: AnsweredDecision[]): Promise<Mandated[]> {
  const yes = group.filter((d) => d.yes);
  if (!deps.mandates || !yes.length) return [];
  return (await deps.mandates.of(yes.map((d) => d.id))).map((m) => ({ decision: yes.find((d) => d.id === m.decisionId)!, to: m.agentId, brief: m.brief }));
}

/**
 * Hands an approved piece of work to its agent, once (its decision is already claimed), as the person who said yes and
 * only if they may talk to it; returns what happened, for the asking agent to tell.
 */
async function handOver(deps: ChatDeps, thread: ChatThreadHead, m: Mandated): Promise<string> {
  const agent = await deps.chat.agent(m.to);
  if (!agent) return 'El agente al que iba lo aprobado ya no está en el equipo: no se ha encargado.';
  if (m.brief === null) return `La regla de ${agent.name} ya vale si la firmó un propietario: la verá en su próxima ejecución.`;
  const by = m.decision.answeredBy;
  if (!by) return `Lo respondieron en el registro, no en la app, así que no se le ha encargado a ${agent.name}.`;
  if ((await deps.chat.levelFor(agent.id, by)) !== 'talk') return `Quien dijo que sí no puede hablar con ${agent.name}, así que no se le ha encargado.`;
  if (!deps.jobs || agent.runner !== 'ghostaff') return `${agent.name} no puede trabajar solo aquí, así que no se le ha encargado.`;
  const r = await delegateRun(deps, deps.jobs, thread, agent, by, m.brief);
  return r.started ? `Ya se lo hemos encargado a ${agent.name}: contará aquí lo que haga.` : `No se le ha podido encargar a ${agent.name}: ${r.said}`;
}

async function wake(deps: ChatDeps, store: DecisionWakeStore, all: AnsweredDecision[]): Promise<boolean> {
  const mandated = await mandatesOf(deps, all);
  // Work for an agent that is busy waits for a later tick, unclaimed; what else was answered goes on.
  const waiting = new Set<string>();
  for (const m of mandated) if (m.brief !== null && (await deps.jobs?.runner?.store.runningSince(m.to))) waiting.add(m.decision.id);
  const group = all.filter((d) => !waiting.has(d.id));
  if (!group.length) return false;
  const first = group[0]!;
  const ids = group.map((d) => d.id);
  const pass = async (reason: string) => {
    await store.claim(ids);
    log.info('engine.decision.wake.skipped', { decisionIds: ids, reason });
    return false;
  };
  const agent = await deps.chat.agent(first.agentId);
  const thread = await deps.chat.thread(first.threadId);
  if (!agent || !thread) return pass('the agent or its conversation is gone');
  // A job agent answers only through its job; an agent brought into someone else's chat or General has no turn of its own
  // there. A boss does in its helper's: it asked there on its own turn, and nobody else would act on the answer.
  if (agent.runner === 'ordago_job') return pass('a job agent');
  if (thread.agentId !== agent.id && !first.helperChat) return pass('not the agent’s own chat');

  let who: string | null = null;
  for (const candidate of [...group.map((d) => d.answeredBy), ...group.map((d) => d.askedBy)]) {
    if (candidate && (await deps.chat.threadLevelFor(thread.id, candidate)) === 'talk') {
      who = candidate;
      break;
    }
  }
  if (!who) return pass('nobody who can still talk there');

  const replyId = await deps.chat.startReply(thread, agent, [STEP]);
  // The agent is answering in that chat right now: the next tick tries again.
  if (!replyId) return false;
  const claimed = new Set(await store.claim(ids));
  if (!claimed.size) {
    await deps.chat.deleteMessage(replyId);
    return false;
  }
  const levels = await readLevels(deps.autonomy, agent.id);
  const handed: string[] = [];
  for (const m of mandated) {
    if (!claimed.has(m.decision.id)) continue;
    handed.push(
      await handOver(deps, thread, m).catch((e: unknown) => {
        log.error('engine.decision.handover.failed', { decisionId: m.decision.id, error: nameOnly(e) });
        return `No se ha podido encargar lo aprobado en «${m.decision.brief.question}».`;
      }),
    );
  }
  const line = wakeLine(group.filter((d) => claimed.has(d.id)).map((d) => d.brief), levels === null || levels.some((l) => l.level !== 'asks'), handed);
  const said = await speakUnasked(deps, thread, agent, replyId, line, who, STEP);
  if (said.ok && tellsNothing(said.text)) {
    await deps.chat.deleteMessage(replyId);
    return false;
  }
  await deps.chat.touchThread(thread.id).catch((e: unknown) => log.warn('engine.decision.wake.touch.failed', { error: nameOnly(e) }));
  return said.ok;
}

interface DueRow {
  id: string;
  agent_id: string;
  question: string;
  recommendation: string | null;
  options: { id: string; text: string }[] | null;
  recommended_option: string | null;
  answer: 'ok' | 'no' | 'nota' | null;
  answer_option: string | null;
  answered_by: string | null;
  answered_by_name: string | null;
  answer_note: string | null;
  closed_at: string | null;
  to_do: boolean | null;
  origin: { thread_id: string; reply_to: string | null; thread: { owner: { reports_to_agent: string | null } | null } | null } | null;
}

const inHelperChat = (r: DueRow) => r.origin?.thread?.owner?.reports_to_agent === r.agent_id;

/** Claims decisions in one statement: the ids this call claimed (none when another got there first). */
async function claimDecisions(admin: SupabaseClient, ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const { data, error } = await admin
    .from('decisions')
    .update({ agent_woken_at: new Date().toISOString() })
    .in('id', ids)
    .is('agent_woken_at', null)
    .select('id')
    .returns<{ id: string }[]>();
  if (error) throw error;
  return (data ?? []).map((r) => r.id);
}

/** The store over Supabase with the service role. */
export function supabaseWakeStore(admin: SupabaseClient): DecisionWakeStore {
  return {
    async due(limit) {
      const { data, error } = await admin
        .from('decisions')
        .select(
          'id, agent_id, question, recommendation, options, recommended_option, answer, answer_option, answered_by, answered_by_name, answer_note, closed_at, to_do, origin:messages!origin_message(thread_id, reply_to, thread:threads!thread_id(owner:agents!agent_id(reports_to_agent)))',
        )
        .not('answer', 'is', null)
        .not('written_back_at', 'is', null)
        .not('origin_message', 'is', null)
        .not('agent_id', 'is', null)
        .is('agent_woken_at', null)
        .order('answered_at', { ascending: true })
        .limit(limit)
        .returns<DueRow[]>();
      if (error) throw error;
      const rows = (data ?? []).filter((r) => r.origin);
      const asked = [...new Set(rows.map((r) => r.origin!.reply_to).filter((id): id is string => !!id))];
      const askers = new Map<string, string>();
      if (asked.length) {
        const q = await admin.from('messages').select('id, author_user').in('id', asked).eq('author_kind', 'person').returns<{ id: string; author_user: string | null }[]>();
        if (q.error) throw q.error;
        for (const m of q.data ?? []) if (m.author_user) askers.set(m.id, m.author_user);
      }
      // A boss in its helper's chat was answering the helper, not a person: it acts for the person at its top (bossWakes.ts).
      const tops = new Map<string, string | null>();
      for (const boss of new Set(rows.filter(inHelperChat).map((r) => r.agent_id))) {
        const top = await admin.rpc('agent_person', { target_agent: boss });
        if (top.error) throw top.error;
        tops.set(boss, (top.data as string | null) ?? null);
      }
      return rows.map((r) => ({
        id: r.id,
        agentId: r.agent_id,
        threadId: r.origin!.thread_id,
        helperChat: inHelperChat(r),
        brief: briefOf(r),
        yes: r.answer === 'ok',
        answeredBy: r.answered_by,
        askedBy: askers.get(r.origin!.reply_to ?? '') ?? (inHelperChat(r) ? tops.get(r.agent_id) : null) ?? null,
      }));
    },
    claim: (ids) => claimDecisions(admin, ids),
  };
}

// Waking an agent's run when a person answers a decision it opened in the record (agent-wake-ups.md, step 1;
// runner.ts startAnswered). Only an answer given in the app counts: a `respuesta` already in a file (an old
// decision on a record's first sync, or one an agent closed itself) was nobody's answer to wait for. It is told
// by `answered_by`, which only the app's answer sets: once written back, the next sync reads the answer from the
// file and marks it `answer_source = 'record'`, but keeps who gave it.

/** A decision a person answered in the app, opened in the record (not from a chat), whose agent was not woken yet. */
export interface AnsweredInRecord {
  id: string;
  agentId: string;
  /** Who answered it in the app: the person a hand-off of the run it wakes asks, when nobody launched it. */
  answeredBy: string | null;
  brief: DecisionBrief;
}

export interface RunWakeStore {
  /** Those answers once written into the record, oldest answer first. */
  due(limit: number): Promise<AnsweredInRecord[]>;
  /** Claims them in one statement; returns the ids this call claimed (none when another got there first). */
  claim(ids: string[]): Promise<string[]>;
  /** Gives back a claim that started nothing (another run of the agent got there first), for the next tick. */
  release(ids: string[]): Promise<void>;
}

/** The store over Supabase with the service role. */
export function supabaseRunWakeStore(admin: SupabaseClient): RunWakeStore {
  return {
    async due(limit) {
      const { data, error } = await admin
        .from('decisions')
        .select('id, agent_id, question, recommendation, options, recommended_option, answer, answer_option, answered_by, answered_by_name, answer_note, closed_at, to_do')
        .not('answer', 'is', null)
        .not('answered_by', 'is', null)
        .not('written_back_at', 'is', null)
        .is('origin_message', null)
        .not('agent_id', 'is', null)
        .is('agent_woken_at', null)
        .order('answered_at', { ascending: true })
        .limit(limit)
        .returns<Omit<DueRow, 'origin'>[]>();
      if (error) throw error;
      return (data ?? []).map((r) => ({ id: r.id, agentId: r.agent_id, answeredBy: r.answered_by, brief: briefOf(r) }));
    },
    claim: (ids) => claimDecisions(admin, ids),
    async release(ids) {
      if (!ids.length) return;
      const { error } = await admin.from('decisions').update({ agent_woken_at: null }).in('id', ids);
      if (error) throw error;
    },
  };
}

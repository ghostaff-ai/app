// An agent's boss handles what its helper needs (docs/plans/ongoing/agents-under-agents.md, decision 2).
//
// A helper (an agent with `reports_to_agent`) has no person of its own: its «te necesita» pushes nobody
// (follows_agent reads `reports_to`). Instead, on the tick, its boss gets one turn in the helper's chat, where anyone
// can read it, as the person at the top of the chain: it answers what it can, and hands it to that person with «te
// necesita» only when a person is needed (messages_notify tells the person at the top a boss's «te necesita» in its
// helper's chat). Each helper's message is claimed once (`messages.boss_woken_at`, set in one statement).
//
// An ask is never dropped. When the boss can have no turn (a job agent, gone, or not of the chat's organisation) or
// it has had its turns for the day in that chat, the ask goes straight to the person at the top; when nobody at the
// top can answer in the chat, to the organisation's owners (`hand_helper_ask`, claimed and told in one go). A boss
// turn that fails hands the ask over the same way (messages_notify), and so does a helper moved off its boss with
// asks waiting (agents_hand_over_asks).

import type { SupabaseClient } from '@supabase/supabase-js';
import { tellsNothing } from '@ghostaff/shared/services';
import { type ChatDeps, speakUnasked } from './chat';
import { log, nameOnly } from './log';
import { NOTHING_NEW } from './runner';
import { step } from './tools';

/** What a helper asked of a person, not yet brought to its boss. */
export interface HelperAsk {
  /** The helper's message. */
  id: string;
  threadId: string;
  helperName: string;
  bossId: string;
  /** The person at the top of the chain, and their name in the organisation; null when nobody. */
  person: string | null;
  personName: string | null;
  /** What the helper said. */
  said: string;
  /** How many of the helper's asks woke a boss in that chat in the last day. */
  recentWakes: number;
}

export interface BossWakeStore {
  /** Helpers' asks since they were put under their boss, oldest first, not yet claimed. */
  due(limit: number): Promise<HelperAsk[]>;
  /** Claims them for a boss turn in one statement; returns the ids this call claimed (none when another got there first). */
  claim(ids: string[]): Promise<string[]>;
  /**
   * Claims one with no boss turn and tells, in one go, the person at the top or the organisation's owners: how many
   * were told, or null when another got there first.
   */
  handOver(id: string, to: 'person' | 'owners'): Promise<number | null>;
}

/** Asks one tick looks at. */
const BATCH = 50;
/** From this many boss turns in a day in one chat, the helper's asks go straight to the person at the top. */
export const BOSS_WAKES_PER_DAY = 3;
/** At most this much of what the helper said goes into the boss's line. */
const SAID_CHARS = 2000;
const STEP = step('Atendiendo a quien tiene a su cargo', 'team');

/** The engine's words to the boss: what its helper needs, and what to do with it. */
export function bossLine(ask: HelperAsk): string {
  const said = ask.said.length > SAID_CHARS ? `${ask.said.slice(0, SAID_CHARS)}…` : ask.said;
  const person = ask.personName ? `@${ask.personName}` : 'una persona';
  return (
    `[Ghostaff: ${ask.helperName} trabaja a tu cargo y acaba de pedir a una persona: «${said}». Lo atiendes tú primero. ` +
    'Contesta aquí lo que puedas resolver tú, con lo que sabes y tus herramientas, o dile qué hacer. ' +
    `Solo si de verdad hace falta una persona (una decisión que es suya, algo que solo ella puede hacer), nombra a ${person} y usa el nivel \`te_necesita\`, ` +
    `en pocas líneas y diciendo qué necesita. Si no hace falta nada, contesta exactamente ${NOTHING_NEW}.]`
  );
}

/**
 * On the tick: one turn of each helper's boss in the helper's chat, for each ask, as the person at the top of the
 * chain. A busy chat is tried again on the next tick; an ask the boss can't take goes straight to a person. Returns
 * the boss turns written.
 */
export async function wakeBosses(deps: ChatDeps, store: BossWakeStore): Promise<number> {
  let woken = 0;
  for (const ask of await store.due(BATCH)) {
    try {
      if (await wake(deps, store, ask)) woken += 1;
    } catch (e) {
      log.error('engine.boss.wake.failed', { messageId: ask.id, error: e });
    }
  }
  return woken;
}

async function wake(deps: ChatDeps, store: BossWakeStore, ask: HelperAsk): Promise<boolean> {
  const handOver = async (to: 'person' | 'owners', reason: string, level: 'info' | 'warn' | 'error') => {
    const told = await store.handOver(ask.id, to);
    log[level]('engine.boss.ask.handed', { messageId: ask.id, to, told, reason });
    return false;
  };
  const thread = await deps.chat.thread(ask.threadId);
  // The chat went with its messages: there is nothing left to answer.
  if (!thread) return false;
  if (!ask.person || (await deps.chat.threadLevelFor(thread.id, ask.person)) !== 'talk') {
    return handOver('owners', 'nobody at the top can answer in the chat', 'warn');
  }
  const boss = await deps.chat.agent(ask.bossId);
  if (!boss) return handOver('person', 'the boss is gone', 'warn');
  if (boss.orgId !== thread.orgId) return handOver('person', 'the boss is of another organisation', 'error');
  // A job agent answers only through its job: it has no turn of its own in a chat.
  if (boss.runner === 'ordago_job') return handOver('person', 'a job agent', 'warn');
  if (ask.recentWakes >= BOSS_WAKES_PER_DAY) return handOver('person', 'the boss had its turns today in this chat', 'info');

  const replyId = await deps.chat.startReply(thread, boss, [STEP], { replyTo: ask.id });
  // Someone is answering in that chat right now: the next tick tries again.
  if (!replyId) return false;
  if (!(await store.claim([ask.id])).length) {
    await deps.chat.deleteMessage(replyId);
    return false;
  }
  let said: { text: string; ok: boolean };
  try {
    said = await speakUnasked(deps, thread, boss, replyId, bossLine(ask), ask.person, STEP);
  } catch (e) {
    // The ask is claimed: a reply left half-written would hide it. Failed, messages_notify hands it to the person
    // at the top, as it does for a turn that failed on its own.
    await deps.chat.updateReply(replyId, { state: 'failed' });
    throw e;
  }
  if (said.ok && tellsNothing(said.text)) {
    await deps.chat.deleteMessage(replyId);
    log.info('engine.boss.wake.nothing', { messageId: ask.id });
    return false;
  }
  await deps.chat.touchThread(thread.id).catch((e: unknown) => log.warn('engine.boss.wake.touch.failed', { error: nameOnly(e) }));
  log.info('engine.boss.wake.done', { messageId: ask.id, ok: said.ok });
  return said.ok;
}

interface DueRow {
  message_id: string;
  thread_id: string;
  helper_name: string;
  boss_id: string;
  person: string | null;
  person_name: string | null;
  said: string;
  recent_wakes: number;
}

/** The store over Supabase with the service role. */
export function supabaseBossWakeStore(admin: SupabaseClient): BossWakeStore {
  return {
    async due(limit) {
      const { data, error } = await admin.rpc('boss_wakes_due', { max_rows: limit });
      if (error) throw error;
      return ((data ?? []) as DueRow[]).map((r) => ({
        id: r.message_id,
        threadId: r.thread_id,
        helperName: r.helper_name,
        bossId: r.boss_id,
        person: r.person,
        personName: r.person_name,
        said: r.said,
        recentWakes: r.recent_wakes,
      }));
    },
    async claim(ids) {
      if (!ids.length) return [];
      const { data, error } = await admin
        .from('messages')
        .update({ boss_woken_at: new Date().toISOString(), boss_wake: 'boss' })
        .in('id', ids)
        .is('boss_woken_at', null)
        .select('id')
        .returns<{ id: string }[]>();
      if (error) throw error;
      return (data ?? []).map((r) => r.id);
    },
    async handOver(id, to) {
      const { data, error } = await admin.rpc('hand_helper_ask', { target_message: id, to_owners: to === 'owners' });
      if (error) throw error;
      return (data as number | null) ?? null;
    },
  };
}

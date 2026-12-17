// An agent's boss handles what its helper needs (docs/plans/ongoing/agents-under-agents.md, decision 2).
//
// A helper (an agent with `reports_to_agent`) has no person of its own: its «te necesita» pushes nobody
// (follows_agent reads `reports_to`). Instead, on the tick, its boss gets one turn in the helper's chat, where anyone
// can read it, as the person at the top of the chain: it answers what it can, and names that person with an
// @mention and «te necesita» only when a person is needed (messages_notify pushes an @mention). Each helper's message
// is claimed once (`messages.boss_woken_at`, set in one statement). After a few wakes in a day in the same chat, the
// boss is told to hand it to the person now, so a boss and its helper never go round in circles.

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
  /** Claims them in one statement; returns the ids this call claimed (none when another got there first). */
  claim(ids: string[]): Promise<string[]>;
}

/** Asks one tick looks at. */
const BATCH = 50;
/** From this many wakes in a day in one chat, the boss hands it to the person instead of answering again. */
export const BOSS_WAKES_PER_DAY = 3;
/** At most this much of what the helper said goes into the boss's line. */
const SAID_CHARS = 2000;
const STEP = step('Atendiendo a quien tiene a su cargo', 'team');

/** The engine's words to the boss: what its helper needs, and what to do with it. */
export function bossLine(ask: HelperAsk): string {
  const said = ask.said.length > SAID_CHARS ? `${ask.said.slice(0, SAID_CHARS)}…` : ask.said;
  const person = ask.personName ? `@${ask.personName}` : 'una persona';
  if (ask.recentWakes >= BOSS_WAKES_PER_DAY) {
    return (
      `[Ghostaff: ${ask.helperName}, que trabaja a tu cargo, vuelve a necesitar a una persona: «${said}». ` +
      `Ya te ha pedido ayuda ${ask.recentWakes} veces hoy en este chat: pásaselo ahora a ${person}, en pocas líneas y diciendo qué hace falta, ` +
      'con tu mensaje en nivel `te_necesita`.]'
    );
  }
  return (
    `[Ghostaff: ${ask.helperName} trabaja a tu cargo y acaba de pedir a una persona: «${said}». Lo atiendes tú primero. ` +
    'Contesta aquí lo que puedas resolver tú, con lo que sabes y tus herramientas, o dile qué hacer. ' +
    `Solo si de verdad hace falta una persona (una decisión que es suya, algo que solo ella puede hacer), nombra a ${person} y usa el nivel \`te_necesita\`, ` +
    `en pocas líneas y diciendo qué necesita. Si no hace falta nada, contesta exactamente ${NOTHING_NEW}.]`
  );
}

/**
 * On the tick: one turn of each helper's boss in the helper's chat, for each ask, as the person at the top of the
 * chain while they can talk there. A busy chat is tried again on the next tick; an ask that can wake nobody is
 * claimed and passed over. Returns the turns written.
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
  const pass = async (reason: string) => {
    await store.claim([ask.id]);
    log.info('engine.boss.wake.skipped', { messageId: ask.id, reason });
    return false;
  };
  const boss = await deps.chat.agent(ask.bossId);
  const thread = await deps.chat.thread(ask.threadId);
  if (!boss || !thread) return pass('the boss or the chat is gone');
  // A job agent answers only through its job: it has no turn of its own in a chat.
  if (boss.runner === 'ordago_job') return pass('a job agent');
  if (!ask.person || (await deps.chat.threadLevelFor(thread.id, ask.person)) !== 'talk') return pass('nobody at the top who can talk there');

  const replyId = await deps.chat.startReply(thread, boss, [STEP], { replyTo: ask.id });
  // Someone is answering in that chat right now: the next tick tries again.
  if (!replyId) return false;
  if (!(await store.claim([ask.id])).length) {
    await deps.chat.deleteMessage(replyId);
    return false;
  }
  const said = await speakUnasked(deps, thread, boss, replyId, bossLine(ask), ask.person, STEP);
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
        .update({ boss_woken_at: new Date().toISOString() })
        .in('id', ids)
        .is('boss_woken_at', null)
        .select('id')
        .returns<{ id: string }[]>();
      if (error) throw error;
      return (data ?? []).map((r) => r.id);
    },
  };
}

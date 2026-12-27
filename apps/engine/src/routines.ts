// Routines on the tick (docs/plans/ongoing/agent-routines.md): what a person
// asked an agent to do on its own at an hour. A routine is a message the
// clock writes for its creator: when it fires, the engine does what it does
// when they write the instruction to the agent, in its chat. A chat agent
// answers with a chat turn; an agent on our runner with a run. Nobody picks
// «chat or job»: that is the agent's runner, the engine's business.
//
// The answer is in the agent's chat, which everyone who can see the agent
// reads (group-chat-per-agent.md). One with nothing to tell (SIN NOVEDAD)
// leaves nothing behind. One whose creator left, or can no longer talk to the
// agent, is paused, and the main agent says so in its chat (decision 5).

import { firedBetween, type Routine, type TeamDuty } from '@ghostaff/shared';
import { isMainAgent, tellsNothing } from '@ghostaff/shared/services';
import { ROUTINE_COLUMNS, routineFromRow, type RoutineRow } from '@ghostaff/shared/services';
import type { SupabaseClient } from '@supabase/supabase-js';
import { answerRoutine, type ChatAgent, type ChatDeps, type ChatThreadHead, type RoutineAsk, routineStep } from './chat';
import type { JobDeps } from './jobs';
import { askRunner } from './runner';
import { log } from './log';
import { reviewHeld } from './teamReview';
import { AGENTS_MAY_WORK, workingOrg } from './openOrgs';

/** The database as routines need it (service role). */
export interface RoutineStore {
  /** Every routine that is not paused. */
  liveRoutines(): Promise<Routine[]>;
  /** Moves `last_fired_at` from `prev` to `to`; false when it was no longer `prev` (another tick took it). */
  claim(id: string, prev: string, to: Date): Promise<boolean>;
  /** Pauses a routine the engine cannot run any more, saying why. */
  pause(id: string, reason: 'creator_gone'): Promise<void>;
  /** Its creator's name, if they may still have it run: a member who talks to the agent. */
  creator(r: Routine): Promise<{ name: string } | null>;
  /** A word from the main agent in its chat. */
  notifyOwners(orgId: string, text: string): Promise<number>;
}

/** How many routines answer at once on one tick: each chat turn holds the request open. */
const AT_ONCE = 4;

/**
 * On the tick: every routine whose hour came since it last fired. Several
 * missed hours start one answer, not a backlog; `last_fired_at` moves first
 * and atomically, so two ticks never answer the same hour twice.
 */
export async function startRoutines(chat: ChatDeps, deps: JobDeps, store: RoutineStore, now: Date = new Date()): Promise<number> {
  const due: Routine[] = [];
  for (const r of await store.liveRoutines()) {
    if (!firedBetween(r, new Date(r.lastFiredAt), now, r.timezone)) continue;
    if (await store.claim(r.id, r.lastFiredAt, now)) due.push(r);
  }
  let started = 0;
  const lanes = lanesOf(due);
  for (let i = 0; i < lanes.length; i += AT_ONCE) {
    await Promise.all(
      lanes.slice(i, i + AT_ONCE).map(async (lane) => {
        for (const r of lane) {
          try {
            if (await fire(chat, deps, store, r, now)) started += 1;
          } catch (e) {
            log.error('engine.routine.answer.failed', { routineId: r.id, error: e });
          }
        }
      }),
    );
  }
  return started;
}

/**
 * What may answer at once: each routine on its own, but an organisation's reviews of the team one after another, in
 * one lane. Each checks its proposals against what the reviews proposed before (teamReview.ts): side by side, as
 * after the engine was down, each would pass the weekly cap before the others wrote theirs.
 */
export function lanesOf(due: Routine[]): Routine[][] {
  const lanes: Routine[][] = [];
  const reviews = new Map<string, Routine[]>();
  for (const r of due) {
    if (!r.duty) {
      lanes.push([r]);
      continue;
    }
    const lane = reviews.get(r.orgId);
    if (lane) lane.push(r);
    else {
      const mine = [r];
      reviews.set(r.orgId, mine);
      lanes.push(mine);
    }
  }
  return lanes;
}

/** One routine's hour: true when it started an answer. */
async function fire(chat: ChatDeps, deps: JobDeps, store: RoutineStore, r: Routine, now: Date): Promise<boolean> {
  const agent = await chat.chat.agent(r.agentId);
  if (!agent || agent.runner === 'ordago_job') return false;
  if (r.duty) return review(chat, deps, store, r, r.duty, agent, now);
  const creator = r.createdBy ? await store.creator(r) : null;
  if (!r.createdBy || !creator) {
    await store.pause(r.id, 'creator_gone');
    await store.notifyOwners(
      r.orgId,
      `He pausado la tarea programada «${r.title}» de ${agent.name}: quien la creó ya no está en la empresa o ya no puede hablar con ${agent.name}. ` +
        'Quien sea propietario puede reanudarla desde la ficha del agente, en Tareas programadas.',
    );
    return false;
  }
  const threadId = await chat.chat.agentChat(agent.id);
  const thread: ChatThreadHead = { id: threadId, orgId: agent.orgId, agentId: agent.id, title: agent.name };
  const replyId = await chat.chat.startReply(thread, agent, [routineStep({ checkIn: r.checkIn })], { routineId: r.id });
  if (!replyId) {
    // The agent is answering in its chat right now: the next tick tries this hour again.
    await store.claim(r.id, now.toISOString(), new Date(r.lastFiredAt));
    return false;
  }
  // One of Dirección's questions is asked in the chat whatever the runner: it is a question, not work.
  if (agent.runner === 'ghostaff' && deps.runner && !r.checkIn) {
    // Its run reports to POST /runs/report, which answers in this message (jobs.ts).
    await askRunner(chat, deps, thread, agent, replyId, r.createdBy, r.id);
    return true;
  }
  await answerInChat(chat, deps, r, agent, thread, replyId, creator.name);
  return true;
}

/**
 * One of Dirección's reviews of the team (teamReview.ts): the organisation's, so no creator to check. It reads
 * how the team did, and a quiet day, a team of Dirección alone or no working AI account costs no turn; else it answers in Dirección's chat, whatever its runner,
 * with the settings tools as every member sees them. True when it started an answer.
 */
async function review(chat: ChatDeps, deps: JobDeps, store: RoutineStore, r: Routine, duty: TeamDuty, agent: ChatAgent, now: Date): Promise<boolean> {
  if (!chat.team || !isMainAgent(agent)) return false;
  const report = await chat.team.report(r.orgId, now, duty);
  const held = reviewHeld(duty, report);
  if (held) {
    log.info('engine.routine.review.held', { orgId: r.orgId, routineId: r.id, why: held });
    return false;
  }
  const threadId = await chat.chat.agentChat(agent.id);
  const thread: ChatThreadHead = { id: threadId, orgId: agent.orgId, agentId: agent.id, title: agent.name };
  const replyId = await chat.chat.startReply(thread, agent, [routineStep({ duty: true })], { routineId: r.id });
  if (!replyId) {
    await store.claim(r.id, now.toISOString(), new Date(r.lastFiredAt));
    return false;
  }
  await answerInChat(chat, deps, r, agent, thread, replyId, 'Ghostaff', { kind: duty, report });
  return true;
}

async function answerInChat(chat: ChatDeps, deps: JobDeps, r: Routine, agent: ChatAgent, thread: ChatThreadHead, replyId: string, from: string, duty?: RoutineAsk['duty']) {
  const runId = await deps.jobs.startRun({
    orgId: agent.orgId,
    agentId: agent.id,
    origin: 'routine',
    routineId: r.id,
    requestedBy: r.createdBy,
    threadId: thread.id,
    messageId: replyId,
  });
  const out = await answerRoutine(chat, thread, agent, replyId, { id: r.id, title: r.title, instruction: r.instruction, from, userId: r.createdBy, checkIn: r.checkIn, duty });
  // A proposal it made stays, whatever it said: its card is in its message (agent-settings.md, decision 8).
  if (out.ok && tellsNothing(out.text) && !out.cards) {
    await chat.chat.deleteMessage(replyId);
    await deps.jobs.finishRun(runId, { state: 'done', summary: null, noteworthy: false, decisionsOpened: 0 });
    return;
  }
  await deps.jobs.finishRun(runId, { state: out.ok ? 'done' : 'failed', summary: out.text || null, noteworthy: true, decisionsOpened: 0 });
  await chat.chat.touchThread(thread.id).catch(() => {});
}

function check<T>(r: { data: T; error: unknown }): T {
  if (r.error) throw r.error;
  return r.data;
}

/** The RoutineStore over Supabase with the service role. */
export function supabaseRoutineStore(admin: SupabaseClient): RoutineStore {
  return {
    async liveRoutines() {
      const rows = check(await admin.from('agent_routines').select(`${ROUTINE_COLUMNS}, ${workingOrg('agent_routines')}`).is(...AGENTS_MAY_WORK).eq('paused', false).limit(5000));
      return ((rows ?? []) as RoutineRow[]).map(routineFromRow);
    },
    async claim(id, prev, to) {
      const rows = check(
        await admin.from('agent_routines').update({ last_fired_at: to.toISOString() }).eq('id', id).eq('last_fired_at', prev).select('id'),
      );
      return (rows ?? []).length === 1;
    },
    async pause(id, reason) {
      check(await admin.from('agent_routines').update({ paused: true, paused_reason: reason, updated_at: new Date().toISOString() }).eq('id', id));
    },
    async creator(r) {
      if (!r.createdBy) return null;
      const m = check(
        await admin.from('memberships').select('role, display_name').eq('org_id', r.orgId).eq('user_id', r.createdBy).maybeSingle(),
      ) as { role: string; display_name: string } | null;
      if (!m) return null;
      const level = check(await admin.rpc('agent_level_for', { target_agent: r.agentId, member: r.createdBy })) as string;
      return level === 'talk' ? { name: m.display_name } : null;
    },
    async notifyOwners(orgId, text) {
      return check(await admin.rpc('notify_owners', { target_org: orgId, body: text })) as number;
    },
  };
}

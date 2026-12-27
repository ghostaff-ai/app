// Something that happened in a system outside Ghostaff puts an agent on our runner to work on it (agent-wake-ups.md): a
// player reports a post in Órdago's app and its agent Comunidad looks at it, before anyone is told. An aviso
// (outsideAvisos.ts) only says something; this starts a run. The key is an owner's, with a scope `wake:<agent id>`.
//
// The call only keeps the event (queue_outside_event, 20261215100000_outside_events.sql); the tick starts one run with
// every event waiting for that agent (runner.ts startOnEvents). What no run looked at reaches people as it came.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { AnswersStore } from './answers';
import { Refusal } from './connections';
import { AGENT_NAME, bodyWords, MAX_EVENT, MAX_TEXT, outsideKey, webLink } from './outsideAvisos';
import type { NoteLimiter } from './transcribe';
import { AGENTS_MAY_WORK, workingOrg } from './openOrgs';

export interface OutsideEvent {
  keyId: string;
  agentId: string;
  /** The sender's own id for what happened: sent twice, kept once. */
  event: string;
  text: string;
}

export interface OutsideEventsDeps {
  store: Pick<AnswersStore, 'keyByHash' | 'agentOf'> & {
    /** The event's id; null when it was already in. */
    queue(e: OutsideEvent): Promise<string | null>;
  };
  /** Events a key may send in an hour. */
  limiter?: NoteLimiter;
}

export const OUTSIDE_EVENTS_PER_HOUR = 60;

/** Runs that events may start of one agent in a day (Madrid): past it, people get the events as they came. */
export const EVENT_RUNS_PER_DAY = 24;

const outOfScope = () => new Refusal(403, 'out_of_scope', 'this key does not wake that agent');

/**
 * POST /events with `Authorization: Bearer <key>`: `agent` (id or slug), `event`, `text`, and optionally `link`.
 * `queued` is false when that event was already in. An agent the key doesn't name is 403, whether it exists or not.
 */
export async function queueOutsideEvent(deps: OutsideEventsDeps, authorization: string | undefined, body: unknown): Promise<{ queued: boolean }> {
  const row = await outsideKey(deps.store, authorization);
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const agent = bodyWords(b, 'agent', 80);
  const event = bodyWords(b, 'event', MAX_EVENT);
  const text = bodyWords(b, 'text', MAX_TEXT);
  const link = webLink(b.link);

  // Before any lookup: a key that wakes nobody learns nothing of which agents exist.
  if (!row.scope.some((s) => s.startsWith('wake:'))) throw outOfScope();
  const agentId = AGENT_NAME.test(agent) ? await deps.store.agentOf(row.orgId, agent) : null;
  if (!agentId || !row.scope.includes(`wake:${agentId}`)) throw outOfScope();
  if (deps.limiter && !deps.limiter.take(row.id)) throw new Refusal(429, 'too_many', 'too many events with this key; try again later');

  const id = await deps.store.queue({ keyId: row.id, agentId, event, text: link ? `${text}\n\n${link}` : text });
  return { queued: id !== null };
}

/** An event waiting for a run of its agent. */
export interface WaitingEvent {
  id: string;
  agentId: string;
  /** The system that sent it, as its key is named. */
  sender: string;
  text: string;
}

/** The events the tick starts runs with. */
export interface EventWakeStore {
  /** Events no tick has taken, the oldest first. */
  due(limit: number): Promise<WaitingEvent[]>;
  /** Takes them in one statement; returns the ids this call took. */
  claim(ids: string[]): Promise<string[]>;
  /** Gives back a claim that started nothing. */
  release(ids: string[]): Promise<void>;
  /** Keeps which run has them, so its failure hands them to people. */
  given(ids: string[], runId: string): Promise<void>;
  /** How many runs events started of the agent since `since`. */
  runsSince(agentId: string, since: Date): Promise<number>;
  /** Tells people of what no run looked at (hand_over_outside_events); how many events. */
  handOver(): Promise<number>;
}

/** Both stores over Supabase, with the service role. */
export function supabaseOutsideEventsStore(admin: SupabaseClient, answers: AnswersStore): OutsideEventsDeps['store'] {
  return {
    keyByHash: answers.keyByHash,
    agentOf: answers.agentOf,
    async queue(e) {
      const { data, error } = await admin.rpc('queue_outside_event', { with_key: e.keyId, target_agent: e.agentId, event_id: e.event, words: e.text });
      // Revoked, or the agent moved off our runner, between the lookup and the write.
      if (error?.code === '42501') throw outOfScope();
      if (error) throw error;
      return (data as string | null) ?? null;
    },
  };
}

export function supabaseEventWakeStore(admin: SupabaseClient, afterPost?: () => void): EventWakeStore {
  return {
    async due(limit) {
      const { data, error } = await admin
        .from('outside_events')
        .select(`id, agent_id, sender, words, ${workingOrg('outside_events')}`)
        .is(...AGENTS_MAY_WORK)
        .is('claimed_at', null)
        .is('handed_at', null)
        .order('created_at', { ascending: true })
        .limit(limit)
        .returns<{ id: string; agent_id: string; sender: string; words: string }[]>();
      if (error) throw error;
      return (data ?? []).map((r) => ({ id: r.id, agentId: r.agent_id, sender: r.sender, text: r.words }));
    },
    async claim(ids) {
      const { data, error } = await admin
        .from('outside_events')
        .update({ claimed_at: new Date().toISOString() })
        .in('id', ids)
        .is('claimed_at', null)
        .is('handed_at', null)
        .select('id')
        .returns<{ id: string }[]>();
      if (error) throw error;
      return (data ?? []).map((r) => r.id);
    },
    async release(ids) {
      if (!ids.length) return;
      const { error } = await admin.from('outside_events').update({ claimed_at: null }).in('id', ids);
      if (error) throw error;
    },
    async given(ids, runId) {
      const { error } = await admin.from('outside_events').update({ run_id: runId }).in('id', ids);
      if (error) throw error;
    },
    async runsSince(agentId, since) {
      const { count, error } = await admin
        .from('agent_runs')
        .select('id', { count: 'exact', head: true })
        .eq('agent_id', agentId)
        .eq('origin', 'event')
        .gte('started_at', since.toISOString());
      if (error) throw error;
      return count ?? 0;
    },
    async handOver() {
      const { data, error } = await admin.rpc('hand_over_outside_events');
      if (error) throw error;
      const told = (data as number | null) ?? 0;
      if (told) afterPost?.();
      return told;
    },
  };
}

/** What the run is told came in, whole events only; the ids of those that fit. */
export function eventsBrief(events: WaitingEvent[], max: number): { text: string; ids: string[] } {
  const said: string[] = [];
  const ids: string[] = [];
  let size = 0;
  for (const e of events) {
    const one = `De «${e.sender}»:\n${e.text}`;
    if (ids.length && size + one.length + 2 > max) break;
    said.push(one);
    ids.push(e.id);
    size += one.length + 2;
  }
  return { text: said.join('\n\n'), ids };
}

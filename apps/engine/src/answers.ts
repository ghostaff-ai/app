// People's answers, read by a system outside Ghostaff with a read key (approvals-and-autonomy.md PR 1):
// Órdago's reels publisher asks whether a person said yes to a piece before it publishes it. The key is an
// owner's, made in the app; the database keeps only its sha-256 (answer_keys). A key reads its own
// organisation's answers within its scope (decisions, or one agent's tray) and nothing else: the engine
// reads with the service role, so the scope is applied here, on every query, from the key's row.

import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Refusal } from './connections';
import { NoteLimiter } from './transcribe';
import { openOrg, ORG_IS_OPEN } from './openOrgs';

/**
 * At most this many answers in one reply. With `since` they come oldest change first, so a client pages
 * through more by asking again from the last one's `changed_at`.
 */
export const MAX_ANSWERS = 500;

export interface AnswerKeyRow {
  id: string;
  orgId: string;
  /** `decisions` or `tray:<agent id>/<tray name>`. */
  scope: string[];
}

/** One answer, as the route gives it. */
export interface AnswerOut {
  id: string;
  source: 'decision' | 'tray';
  agent_id: string | null;
  decision_id: string | null;
  record_id: string | null;
  tray: string | null;
  item: string | null;
  action: string;
  answer: 'ok' | 'no' | 'nota' | null;
  note: string | null;
  answered_by_name: string | null;
  answered_at: string;
  undone_at: string | null;
  /** A rule's text, as the person signed it. */
  answer_text: string | null;
  /** When it last changed: given, or taken back. What `since` compares, at the database's precision. */
  changed_at: string;
}

export interface AnswerQuery {
  /** Only this agent's (its id). */
  agentId?: string;
  tray?: string;
  item?: string;
  /** Given or taken back after this time, as the client sent it (the database's microseconds kept). */
  since?: string;
  limit: number;
}

export interface AnswersStore {
  /** The unrevoked key with this sha-256, or null. */
  keyByHash(hash: string): Promise<AnswerKeyRow | null>;
  /** The agent of this organisation with this id or slug, or null. */
  agentOf(orgId: string, idOrSlug: string): Promise<string | null>;
  /** The organisation's answers within `scope`, newest first. */
  answers(orgId: string, scope: string[], q: AnswerQuery): Promise<AnswerOut[]>;
  /** When the key was last used, for the owner's list. */
  touch(keyId: string): Promise<void>;
}

export interface AnswersDeps {
  store: AnswersStore;
  /** Calls a key may make in an hour. */
  limiter?: NoteLimiter;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NAME = /^[a-z0-9][a-z0-9-]{0,79}$/;

export function keyHash(key: string): string {
  return createHash('sha256').update(key, 'utf8').digest('hex');
}

const outOfScope = () => new Refusal(403, 'out_of_scope', 'this key does not read that agent or tray');

/**
 * Whether the scope can read anything of what an `agent` and `tray` narrowed to: a tray needs its own
 * `tray:` entry (of that agent when one is named); an agent alone, one of its trays or `decisions`.
 */
export function covers(scope: string[], agentId: string | null, tray: string | null): boolean {
  return scope.some((s) => {
    if (s === 'decisions') return tray === null;
    const m = /^tray:([0-9a-f-]{36})\/([a-z0-9][a-z0-9-]{0,59})$/.exec(s);
    return !!m && (agentId === null || m[1] === agentId) && (tray === null || m[2] === tray);
  });
}

/** The scope as PostgREST's `or` filter: each entry a trusted shape, checked again here before it goes in. */
export function scopeFilter(scope: string[]): string | null {
  const parts: string[] = [];
  for (const s of scope) {
    if (s === 'decisions') parts.push('source.eq.decision');
    const m = /^tray:([0-9a-f-]{36})\/([a-z0-9][a-z0-9-]{0,59})$/.exec(s);
    if (m && UUID.test(m[1]!)) parts.push(`and(source.eq.tray,agent_id.eq.${m[1]},tray.eq.${m[2]})`);
  }
  return parts.length ? parts.join(',') : null;
}

/**
 * GET /answers with `Authorization: Bearer <key>`: `agent` (id or slug), `tray`, `item`, `since` (ISO time)
 * and `limit` narrow it. A key that doesn't exist or was revoked is 401, the same either way. An `agent` or
 * `tray` the key's scope doesn't reach, or an agent that isn't there, is 403 `out_of_scope`, the same either way.
 */
export async function readAnswers(deps: AnswersDeps, authorization: string | undefined, params: Record<string, string | undefined>) {
  const key = authorization?.match(/^Bearer (gak_[0-9a-f]{64})$/)?.[1];
  const row = key ? await deps.store.keyByHash(keyHash(key)) : null;
  if (!row) throw new Refusal(401, 'unauthorized', 'a valid read key, as Authorization: Bearer gak_…');
  if (deps.limiter && !deps.limiter.take(row.id)) throw new Refusal(429, 'too_many', 'too many calls with this key; wait a while');

  const q: AnswerQuery = { limit: MAX_ANSWERS };
  if (params.limit !== undefined) {
    const n = Number(params.limit);
    if (!Number.isInteger(n) || n < 1 || n > MAX_ANSWERS) throw new Refusal(400, 'bad_request', `limit is 1 to ${MAX_ANSWERS}`);
    q.limit = n;
  }
  if (params.since !== undefined) {
    // Checked as a time, then passed on as sent: toISOString would cut a row's microseconds, and the
    // last answer would come back on every call.
    if (!/^\d{4}-\d{2}-\d{2}T[0-9:.]+(Z|[+-]\d{2}:?\d{2})$/.test(params.since) || Number.isNaN(Date.parse(params.since))) {
      throw new Refusal(400, 'bad_request', 'since is an ISO time with its zone');
    }
    q.since = params.since;
  }
  for (const k of ['tray', 'item'] as const) {
    const v = params[k];
    if (v === undefined) continue;
    if (!NAME.test(v)) throw new Refusal(400, 'bad_request', `${k} is a name of lowercase letters, digits and dashes`);
    q[k] = v;
  }
  if (params.agent !== undefined) {
    const agentId = NAME.test(params.agent) || UUID.test(params.agent) ? await deps.store.agentOf(row.orgId, params.agent) : null;
    // An agent that isn't there is refused exactly like one the key may not read: a key learns nothing of which
    // agents exist.
    if (!agentId) throw outOfScope();
    q.agentId = agentId;
  }
  // A client asking for one agent's tray must be able to tell «nobody answered» from «this key can't read it»: an
  // empty list for both would let a key made for another tray pass for one that sees no veto.
  if ((q.agentId || q.tray) && !covers(row.scope, q.agentId ?? null, q.tray ?? null)) throw outOfScope();

  const filter = scopeFilter(row.scope);
  const answers = filter ? await deps.store.answers(row.orgId, row.scope, q) : [];
  await deps.store.touch(row.id);
  return { answers };
}

/** The store over Supabase, with the service role: every query carries the key's organisation and scope. */
export function supabaseAnswersStore(admin: SupabaseClient): AnswersStore {
  return {
    async keyByHash(hash) {
      const { data, error } = await admin.from('answer_keys').select(`id, org_id, scope, ${openOrg('answer_keys')}`).is(...ORG_IS_OPEN).eq('key_hash', hash).is('revoked_at', null).maybeSingle();
      if (error) throw error;
      const r = data as { id: string; org_id: string; scope: string[] } | null;
      return r ? { id: r.id, orgId: r.org_id, scope: r.scope } : null;
    },
    async agentOf(orgId, idOrSlug) {
      const { data, error } = await admin
        .from('agents')
        .select('id')
        .eq('org_id', orgId)
        .eq(UUID.test(idOrSlug) ? 'id' : 'slug', idOrSlug)
        .maybeSingle();
      if (error) throw error;
      return (data as { id: string } | null)?.id ?? null;
    },
    async answers(orgId, scope, q) {
      const filter = scopeFilter(scope);
      if (!filter) return [];
      let query = admin
        .from('answers')
        .select('id, source, agent_id, decision_id, record_id, tray, item, action, answer, note, answer_text, answered_by_name, answered_at, undone_at, changed_at')
        .eq('org_id', orgId)
        .or(filter);
      if (q.agentId) query = query.eq('agent_id', q.agentId);
      if (q.tray) query = query.eq('tray', q.tray);
      if (q.item) query = query.eq('item', q.item);
      // With a cursor, oldest change first and the limit after, so asking again from the last row skips nothing;
      // without one, the newest answers.
      query = q.since
        ? query.gt('changed_at', q.since).order('changed_at', { ascending: true }).order('id', { ascending: true })
        : query.order('answered_at', { ascending: false });
      const { data, error } = await query.limit(q.limit);
      if (error) throw error;
      return (data ?? []) as AnswerOut[];
    },
    async touch(keyId) {
      const { error } = await admin.from('answer_keys').update({ last_used_at: new Date().toISOString() }).eq('id', keyId);
      if (error) throw error;
    },
  };
}

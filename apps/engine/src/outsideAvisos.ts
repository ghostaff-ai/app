// An agent's aviso fired by a system outside Ghostaff (ordago-notices-off-telegram.md): Órdago's monitoring says the
// app is crashing, and it lands in Desarrollo's chat and on the phones of whoever wants that aviso, with no model run.
// The key is an owner's, as the read keys are (answers.ts), with a scope `aviso:<agent id>/<aviso key>`. The database
// checks that scope again, posts an event once however often it is sent, and pushes as for any aviso
// (fire_outside_aviso, 20261214400000_outside_avisos.sql).

import type { SupabaseClient } from '@supabase/supabase-js';
import { type AnswersStore, keyHash } from './answers';
import { Refusal } from './connections';
import type { NoteLimiter } from './transcribe';

export interface OutsideAviso {
  keyId: string;
  agentId: string;
  aviso: string;
  /** The sender's own id for what happened: sent twice, posted once. */
  event: string;
  text: string;
  /** Posted without a push: what it told of is over. */
  quiet: boolean;
}

export interface OutsideAvisosStore extends Pick<AnswersStore, 'keyByHash' | 'agentOf'> {
  /** The message's id; null when the event was already posted. */
  fire(a: OutsideAviso): Promise<string | null>;
}

export interface OutsideAvisosDeps {
  store: OutsideAvisosStore;
  /** Avisos a key may send in an hour. */
  limiter?: NoteLimiter;
}

/** A system gone wrong repeats itself: past this, it is noise, and the sender tries again later. */
export const OUTSIDE_AVISOS_PER_HOUR = 60;
export const MAX_AVISO_BODY = 16 * 1024;
const MAX_TEXT = 3500;
const MAX_LINK = 400;
const MAX_EVENT = 200;

const outOfScope = () => new Refusal(403, 'out_of_scope', 'this key does not fire that aviso');

/** The link as it goes in the chat, or a refusal: only the web. */
function webLink(v: unknown): string | null {
  if (v === undefined || v === null || v === '') return null;
  const url = typeof v === 'string' && v.length <= MAX_LINK && URL.canParse(v) ? new URL(v) : null;
  if (!url || !['https:', 'http:'].includes(url.protocol)) throw new Refusal(400, 'bad_request', `link is a web address of up to ${MAX_LINK} characters`);
  return url.href;
}

/**
 * POST /avisos with `Authorization: Bearer <key>`: `agent` (id or slug), `aviso` (its key), `event`, `text`, and
 * optionally `link` and `quiet`. `posted` is false when that event was already in. An agent or aviso the key doesn't
 * name is 403, the same whether it exists or not.
 */
export async function fireOutsideAviso(deps: OutsideAvisosDeps, authorization: string | undefined, body: unknown): Promise<{ posted: boolean }> {
  const key = authorization?.match(/^Bearer (gak_[0-9a-f]{64})$/)?.[1];
  const row = key ? await deps.store.keyByHash(keyHash(key)) : null;
  if (!row) throw new Refusal(401, 'unauthorized', 'a valid key, as Authorization: Bearer gak_…');

  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const words = (name: string, max: number) => {
    const v = typeof b[name] === 'string' ? (b[name] as string).trim() : '';
    if (!v || v.length > max) throw new Refusal(400, 'bad_request', `${name} is 1 to ${max} characters`);
    return v;
  };
  const agent = words('agent', 80);
  const aviso = words('aviso', 40);
  const event = words('event', MAX_EVENT);
  const text = words('text', MAX_TEXT);
  const link = webLink(b.link);
  if (b.quiet !== undefined && typeof b.quiet !== 'boolean') throw new Refusal(400, 'bad_request', 'quiet is true or false');

  // Before any lookup: a key that fires nothing learns nothing of which agents exist.
  if (!row.scope.some((s) => s.startsWith('aviso:'))) throw outOfScope();
  const agentId = /^[a-z0-9][a-z0-9-]{0,79}$/.test(agent) ? await deps.store.agentOf(row.orgId, agent) : null;
  if (!agentId || !row.scope.includes(`aviso:${agentId}/${aviso}`)) throw outOfScope();
  if (deps.limiter && !deps.limiter.take(row.id)) throw new Refusal(429, 'too_many', 'too many avisos with this key; try again later');

  const id = await deps.store.fire({ keyId: row.id, agentId, aviso, event, text: link ? `${text}\n\n${link}` : text, quiet: b.quiet === true });
  return { posted: id !== null };
}

/** The store over Supabase, with the service role. `afterPost` sends the pushes now rather than at the next tick. */
export function supabaseOutsideAvisosStore(admin: SupabaseClient, answers: AnswersStore, afterPost?: () => void): OutsideAvisosStore {
  return {
    keyByHash: answers.keyByHash,
    agentOf: answers.agentOf,
    async fire(a) {
      const { data, error } = await admin.rpc('fire_outside_aviso', {
        with_key: a.keyId, target_agent: a.agentId, aviso: a.aviso, event_id: a.event, words: a.text, quiet: a.quiet,
      });
      // Revoked, or the aviso deleted, between the lookup and the post.
      if (error?.code === '42501') throw outOfScope();
      if (error) throw error;
      if (data) afterPost?.();
      return (data as string | null) ?? null;
    },
  };
}

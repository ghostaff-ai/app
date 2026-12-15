// Keys for a system outside Ghostaff (approvals-and-autonomy.md PR 1): an owner makes one for Órdago's reels
// publisher, say, which reads people's answers with it through the engine's GET /answers, or for its monitoring,
// which fires an agent's aviso with POST /avisos (ordago-notices-off-telegram.md) or puts one to work with POST /events.
// The database keeps only its sha-256 and checks the owner (create_answer_key, revoke_answer_key,
// list_answer_keys); the plain key is shown once, when it is made.

import type { SupabaseClient } from '@supabase/supabase-js';

/** What a key may do: read an organisation's decisions, or one tray of one of its agents; fire one aviso of an agent; or put an agent to work on what it sends. */
export type AnswerKeyScope = { kind: 'decisions' } | { kind: 'tray'; agentId: string; tray: string } | { kind: 'aviso'; agentId: string; aviso: string } | { kind: 'wake'; agentId: string };

export interface AnswerKey {
  id: string;
  name: string;
  scope: AnswerKeyScope[];
  createdByName: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

/** The database's words for a scope: `decisions`, `tray:<agent id>/<tray name>`, `aviso:<agent id>/<aviso key>` or `wake:<agent id>`. */
export function scopeText(s: AnswerKeyScope): string {
  if (s.kind === 'decisions') return 'decisions';
  if (s.kind === 'wake') return `wake:${s.agentId}`;
  return s.kind === 'tray' ? `tray:${s.agentId}/${s.tray}` : `aviso:${s.agentId}/${s.aviso}`;
}

/** A scope from the database's words; null for one this build doesn't know. */
export function scopeFromText(t: string): AnswerKeyScope | null {
  if (t === 'decisions') return { kind: 'decisions' };
  const wake = /^wake:([0-9a-f-]{36})$/.exec(t);
  if (wake) return { kind: 'wake', agentId: wake[1]! };
  const m = /^(tray|aviso):([0-9a-f-]{36})\/([a-z0-9][a-z0-9-]*)$/.exec(t);
  if (!m) return null;
  return m[1] === 'tray' ? { kind: 'tray', agentId: m[2]!, tray: m[3]! } : { kind: 'aviso', agentId: m[2]!, aviso: m[3]! };
}

/** The organisation's keys, revoked ones last. Owners only. */
export async function listAnswerKeys(client: SupabaseClient, orgId: string): Promise<AnswerKey[]> {
  const { data, error } = await client.rpc('list_answer_keys', { target_org: orgId });
  if (error) throw error;
  return (
    (data ?? []) as Array<{
      id: string;
      name: string;
      scope: string[];
      created_by_name: string | null;
      created_at: string;
      last_used_at: string | null;
      revoked_at: string | null;
    }>
  ).map((k) => ({
    id: k.id,
    name: k.name,
    scope: k.scope.map(scopeFromText).filter((s): s is AnswerKeyScope => s !== null),
    createdByName: k.created_by_name,
    createdAt: k.created_at,
    lastUsedAt: k.last_used_at,
    revokedAt: k.revoked_at,
  }));
}

/** Makes a key and returns it in plain text: the only time anyone sees it. Owners only. */
export async function createAnswerKey(client: SupabaseClient, orgId: string, name: string, scope: AnswerKeyScope[]): Promise<string> {
  const { data, error } = await client.rpc('create_answer_key', { target_org: orgId, key_name: name, key_scope: scope.map(scopeText) });
  if (error) throw error;
  return data as string;
}

/** The key stops working at once. Owners only. */
export async function revokeAnswerKey(client: SupabaseClient, keyId: string): Promise<void> {
  const { error } = await client.rpc('revoke_answer_key', { key_id: keyId });
  if (error) throw error;
}

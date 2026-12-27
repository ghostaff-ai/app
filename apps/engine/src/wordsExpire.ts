// What some agents said and were told is kept 90 days (20261227100000_agent_words_expire.sql): their chats' messages and
// files, and their runs' texts. For agents that outside events put to work on strangers' words (outsideEvents.ts):
// Órdago's Comunidad reads what players write. Which agents: WORDS_EXPIRE_AGENTS (scripts/env.sh), ids separated by
// spaces; empty is none, and everyone else's chats are kept as always. Counts are logged, never a word.

import type { SupabaseClient } from '@supabase/supabase-js';
import { isUuid } from './files';
import { log } from './log';
import { TRANSCRIPT_DAYS } from './transcripts';

/** As long as their runs' transcripts, which hold the same words. */
export const WORDS_DAYS = TRANSCRIPT_DAYS;

/** The agents WORDS_EXPIRE_AGENTS names. One that isn't an id fails, rather than keep its words without saying so. */
export function wordsExpireAgents(value: string | undefined): string[] {
  const ids = (value ?? '').split(' ').filter(Boolean);
  const wrong = ids.filter((id) => !isUuid(id));
  if (wrong.length) throw new Error(`WORDS_EXPIRE_AGENTS names no agent's id: ${wrong.join(' ')}`);
  return ids;
}

/** On the tick: deletes what is past its 90 days, a batch at a time; how many messages, files and runs. */
export async function expireWords(admin: SupabaseClient, agentIds: string[], now: Date = new Date()): Promise<number> {
  if (!agentIds.length) return 0;
  const before = new Date(now.getTime() - WORDS_DAYS * 86_400_000).toISOString();
  const { data, error } = await admin.rpc('expire_agent_words', { target_agents: agentIds, before }).single<{ agents: number; messages: number; quotes: number; runs: number }>();
  if (error) throw error;
  const { agents, messages, quotes, runs } = data;
  if (agents < new Set(agentIds).size) log.error('engine.words.expire.agentMissing', { named: agentIds.length, found: agents });

  const listed = await admin.rpc('expired_agent_files', { target_agents: agentIds, before });
  if (listed.error) throw listed.error;
  const files = (listed.data ?? []) as { bucket: string; name: string }[];
  for (const bucket of new Set(files.map((f) => f.bucket))) {
    const removed = await admin.storage.from(bucket).remove(files.filter((f) => f.bucket === bucket).map((f) => f.name));
    if (removed.error) throw removed.error;
  }
  const total = messages + runs + files.length;
  if (total) log.info('engine.words.expire.finished', { messages, quotes, runs, files: files.length });
  return total;
}

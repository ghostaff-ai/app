// Bringing a chat's export into General (docs/plans/ongoing/chat-import.md). Owners only: the database checks it
// (import_chat_messages, imported_messages). Its voice notes go through the engine (importVoiceNote).

import type { SupabaseClient } from '@supabase/supabase-js';
import type { ImportedMessage, ImportPlan } from '../chatImport';

/** The most PostgREST returns in one read (supabase/config.toml, `max_rows`). */
const PAGE = 1000;
/** The most texts the database takes at once. */
export const IMPORT_BATCH = 500;

/** What of this chat is already in the organisation's General. */
export async function listImportedMessages(client: SupabaseClient, orgId: string, keyPrefix: string): Promise<ImportedMessage[]> {
  const all: ImportedMessage[] = [];
  for (;;) {
    const { data, error } = await client.rpc('imported_messages', { target_org: orgId, prefix: keyPrefix }).range(all.length, all.length + PAGE - 1);
    if (error) throw error;
    const rows = (data ?? []) as Array<{ import_key: string; author_user: string | null; transcription: ImportedMessage['transcription'] }>;
    all.push(...rows.map((r) => ({ key: r.import_key, authorUserId: r.author_user, transcription: r.transcription })));
    if (rows.length < PAGE) return all;
  }
}

/** Writes up to IMPORT_BATCH texts, each once however often it is sent; how many were new. */
export async function importChatMessages(client: SupabaseClient, orgId: string, batch: ImportPlan['texts']): Promise<number> {
  const { data, error } = await client.rpc('import_chat_messages', { target_org: orgId, batch });
  if (error) throw error;
  return data as number;
}

import type { SupabaseClient } from '@supabase/supabase-js';
import { AI_CONSENT_VERSION, type ReportReason } from '../storeRequirements';

// The permission before a person's data goes to an AI, and reporting an agent's message to Ghostaff
// (docs/plans/ongoing/public-release.md). The rules are the database's (20261224950000_store_requirements.sql,
// 20261227100000_withdraw_ai_consent.sql).

/** A database from before `ai_consents`: PostgREST doesn't know the table. */
const NO_SUCH_TABLE = 'PGRST205';

/**
 * Whether the signed-in person has agreed to today's words. A database from before the table can't keep an answer, so
 * nobody is asked there; any other failure is thrown, as nobody knows.
 */
export async function hasAgreedToAi(client: SupabaseClient, userId: string): Promise<boolean> {
  const { data, error } = await client.from('ai_consents').select('version').eq('user_id', userId).maybeSingle<{ version: number }>();
  if (error?.code === NO_SUCH_TABLE) return true;
  if (error) throw error;
  return (data?.version ?? 0) >= AI_CONSENT_VERSION;
}

/** Keeps that the signed-in person agreed. */
export async function agreeToAi(client: SupabaseClient): Promise<void> {
  const { error } = await client.rpc('agree_to_ai', { agreed_version: AI_CONSENT_VERSION });
  if (error) throw error;
}

/** The signed-in person takes that permission back: the database takes no more of their messages, from any device. */
export async function withdrawAiConsent(client: SupabaseClient): Promise<void> {
  const { error } = await client.rpc('withdraw_ai_consent');
  if (error) throw error;
}

/** Reports an agent's message to Ghostaff. The database reads its words; again, it changes nothing. */
export async function reportMessage(client: SupabaseClient, messageId: string, reason: ReportReason): Promise<void> {
  const { error } = await client.rpc('report_message', { target_message: messageId, why: reason });
  if (error) throw error;
}

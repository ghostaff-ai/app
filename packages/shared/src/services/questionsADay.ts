// How many questions a day a person's agents may put before them (supabase/migrations/20261223300000_questions_a_day.sql):
// theirs alone, across the organisations that have the limit. The database orders and holds the rest.

import type { SupabaseClient } from '@supabase/supabase-js';

export const DEFAULT_QUESTIONS_A_DAY = 5;
export const MAX_QUESTIONS_A_DAY = 20;

/** The signed-in person's number; null when none of these organisations has the limit. */
export async function getQuestionsADay(client: SupabaseClient, orgIds: string[]): Promise<number | null> {
  if (!orgIds.length) return null;
  const [orgs, prefs] = await Promise.all([
    client.from('organizations').select('id').in('id', orgIds).eq('runs_between_answers', true),
    client.from('push_preferences').select('questions_a_day').maybeSingle(),
  ]);
  if (orgs.error) throw orgs.error;
  if (prefs.error) throw prefs.error;
  if (!orgs.data?.length) return null;
  return (prefs.data as { questions_a_day?: number } | null)?.questions_a_day ?? DEFAULT_QUESTIONS_A_DAY;
}

/** The questions of these organisations held for the signed-in person until their next morning: past their day's number. */
export async function listHeldQuestions(client: SupabaseClient, orgIds: string[], now = new Date()): Promise<{ id: string; orgId: string }[]> {
  if (!orgIds.length) return [];
  const { data, error } = await client
    .from('decision_snoozes')
    .select('decision_id, org_id')
    .in('org_id', orgIds)
    .eq('held', true)
    .gt('until', now.toISOString())
    .returns<{ decision_id: string; org_id: string }[]>();
  if (error) throw error;
  return (data ?? []).map((r) => ({ id: r.decision_id, orgId: r.org_id }));
}

/** Changes the signed-in person's number, 1 to MAX_QUESTIONS_A_DAY. */
export async function setQuestionsADay(client: SupabaseClient, aDay: number): Promise<void> {
  const { error } = await client.rpc('set_questions_a_day', { a_day: aDay });
  if (error) throw error;
}

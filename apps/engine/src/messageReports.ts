// The agents' messages people report to Ghostaff with «Denunciar» (docs/plans/ongoing/public-release.md). The app reports
// through the database (report_message); here the tick tells the founders, in the space REPORTS_ORG names, and deletes
// the old ones. What was said is never logged nor posted.

import type { SupabaseClient } from '@supabase/supabase-js';

/** Tells the founders of the reports they haven't heard of, at most once in three hours; how many. With nobody to tell, fails while one waits. */
export async function tellReports(admin: SupabaseClient, orgSlug: string): Promise<number> {
  const { count, error: countError } = await admin.from('message_reports').select('id', { count: 'exact', head: true }).is('told_at', null);
  if (countError) throw countError;
  if (!count) return 0;
  if (!orgSlug) throw new Error(`${count} reported messages and nobody to tell: set REPORTS_ORG`);
  const { data: org, error: orgError } = await admin.from('organizations').select('id').eq('slug', orgSlug).maybeSingle<{ id: string }>();
  if (orgError) throw orgError;
  if (!org) throw new Error(`REPORTS_ORG names no organisation: ${orgSlug}`);
  const { data, error } = await admin.rpc('tell_message_reports', { target_org: org.id });
  if (error) throw error;
  return data as number;
}

/** Deletes the reports past their 180 days; how many. */
export async function forgetOldReports(admin: SupabaseClient): Promise<number> {
  const { data, error } = await admin.rpc('forget_old_message_reports');
  if (error) throw error;
  return data as number;
}

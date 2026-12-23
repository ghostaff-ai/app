import type { SupabaseClient, User } from '@supabase/supabase-js';

/**
 * Who a token belongs to: null when Supabase refuses it (expired, its session ended, not a token). Throws when
 * Supabase didn't say (down, too slow, too many requests): that is no reason to tell someone their sign-in ended
 * (docs/incidents/2026-12-22-voice-notes-refused-while-supabase-was-down.md).
 */
export async function signedInUser(auth: Pick<SupabaseClient['auth'], 'getUser'>, token: string): Promise<User | null> {
  const { data, error } = await auth.getUser(token);
  if (!error) return data.user ?? null;
  const status = error.status ?? 0;
  if (status >= 400 && status < 500 && status !== 408 && status !== 429) return null;
  throw error;
}

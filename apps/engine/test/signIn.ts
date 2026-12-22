import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/** Signs a test's person in as the app does, with the code of an email (never sent): no password opens a session. */
export async function signIn(admin: SupabaseClient, client: SupabaseClient, email: string) {
  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  if (link.error) return { data: { session: null, user: null }, error: link.error };
  return client.auth.verifyOtp({ email, token: link.data.properties.email_otp, type: 'email' });
}

/** The access token of a person signed in that way. */
export async function accessToken(url: string, key: string, email: string): Promise<string> {
  const options = { auth: { persistSession: false } };
  const { data, error } = await signIn(createClient(url, key, options), createClient(url, key, options), email);
  if (error) throw error;
  if (!data.session) throw new Error(`no session for ${email}`);
  return data.session.access_token;
}

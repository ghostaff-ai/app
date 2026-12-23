// People sign in with the emailed code, never a password (20261223650000_no_password_sessions.sql), against the
// real Supabase Auth: the code opens a session that renews, and a password opens none.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signIn } from './signIn';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('sessions without a password, against the local Supabase', () => {
  const email = `no-password-${randomUUID()}@example.test`;
  const password = `pw-${randomUUID()}`;
  const client = () => createClient(url!, key!, { auth: { persistSession: false, autoRefreshToken: false } });
  let admin: SupabaseClient;

  const idOf = async () => {
    const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
    if (error) throw error;
    return data.user.id;
  };

  beforeAll(() => {
    admin = client();
  });
  afterAll(async () => {
    if (admin) await admin.auth.admin.deleteUser(await idOf());
  });

  // As the app asks for it: Auth signs a new address up on the way, and with «Confirm email» off that is a password session.
  it('sends a new person their first code', async () => {
    const { error } = await client().auth.signInWithOtp({ email: `first-${email}`, options: { shouldCreateUser: true } });
    expect(error).toBeNull();
    const { data } = await admin.auth.admin.generateLink({ type: 'magiclink', email: `first-${email}` });
    if (data.user) await admin.auth.admin.deleteUser(data.user.id);
  });

  it('opens none with a password, before or after the person signs in with the code', async () => {
    const signedUp = await client().auth.signUp({ email, password });
    expect(signedUp.data.session).toBeNull();
    expect((await client().auth.signInWithPassword({ email, password })).data.session).toBeNull();

    const owner = client();
    const { data, error } = await signIn(admin, owner, email);
    expect(error).toBeNull();
    expect(data.user?.email).toBe(email);
    const renewed = await owner.auth.refreshSession();
    expect(renewed.error).toBeNull();
    expect(renewed.data.session?.access_token).toBeTruthy();

    expect((await client().auth.signInWithPassword({ email, password })).data.session).toBeNull();
    // The owner is still in after the password was tried.
    expect((await owner.auth.refreshSession()).error).toBeNull();
  });
});

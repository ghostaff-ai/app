import type { SupabaseClient } from '@supabase/supabase-js';
import type { MembershipRole, MyOrganization } from '../models';

// A person deleting their account, and bringing it back (docs/plans/ongoing/leave-and-export.md). The
// rules are the database's (supabase/migrations/20261223672000_delete_account.sql); what is worked out
// here is only what a screen says before asking.

/** The day the signed-in person's account is deleted for good; null when it isn't being. */
export async function myAccountClosing(client: SupabaseClient): Promise<string | null> {
  const { data, error } = await client.rpc('my_account_closing');
  if (error) throw error;
  return (data as string | null) ?? null;
}

/** Deletes the signed-in person's account in 30 days; only within ten minutes of signing in. Returns the day. */
export async function deleteMyAccount(client: SupabaseClient): Promise<string> {
  const { data, error } = await client.rpc('delete_my_account');
  if (error) throw error;
  return data as string;
}

/** Refused because the session was signed in too long ago: sign in again and ask again. */
export const needsFreshSignIn = (e: unknown): boolean => (e as { hint?: unknown } | null)?.hint === 'reauthenticate';

/** Brings the account back. Returns the spaces that don't come back with it: their names, null for one already gone. */
export async function keepMyAccount(client: SupabaseClient): Promise<(string | null)[]> {
  const { data, error } = await client.rpc('keep_my_account');
  if (error) throw error;
  return (data as (string | null)[] | null) ?? [];
}

export interface AccountSpaces {
  /** Nobody else is in them: they close with the account. */
  alone: MyOrganization[];
  /** Others are, and none of them is an owner: they keep the account from being deleted. */
  onlyOwner: MyOrganization[];
  /** They go on without the person. */
  shared: MyOrganization[];
}

/** What deleting the account does to each of the person's spaces, as start_account_closing decides it. */
export async function accountSpaces(client: SupabaseClient, userId: string, spaces: MyOrganization[]): Promise<AccountSpaces> {
  if (!spaces.length) return { alone: [], onlyOwner: [], shared: [] };
  const { data, error } = await client
    .from('memberships')
    .select('org_id, role')
    .in(
      'org_id',
      spaces.map((s) => s.id),
    )
    .neq('user_id', userId)
    .returns<{ org_id: string; role: MembershipRole }[]>();
  if (error) throw error;
  const others = (s: MyOrganization) => (data ?? []).filter((m) => m.org_id === s.id);
  const owned = (s: MyOrganization) => others(s).some((m) => m.role === 'owner');
  return {
    alone: spaces.filter((s) => !others(s).length),
    onlyOwner: spaces.filter((s) => others(s).length > 0 && !owned(s)),
    shared: spaces.filter(owned),
  };
}

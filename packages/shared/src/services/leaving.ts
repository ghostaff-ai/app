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
    .select('org_id, user_id, role')
    .in(
      'org_id',
      spaces.map((s) => s.id),
    )
    .returns<{ org_id: string; user_id: string; role: MembershipRole }[]>();
  if (error) throw error;
  // A space they are no longer in shows nobody, and would look like one they are alone in.
  const still = spaces.filter((s) => (data ?? []).some((m) => m.org_id === s.id && m.user_id === userId));
  const others = (s: MyOrganization) => (data ?? []).filter((m) => m.org_id === s.id && m.user_id !== userId);
  const owned = (s: MyOrganization) => others(s).some((m) => m.role === 'owner');
  return {
    alone: still.filter((s) => !others(s).length),
    onlyOwner: still.filter((s) => others(s).length > 0 && !owned(s)),
    shared: still.filter(owned),
  };
}

/** An owner takes someone out of the organisation: at once, and what was theirs to look after passes to that owner. */
export async function removeMember(client: SupabaseClient, orgId: string, userId: string): Promise<void> {
  const { error } = await client.rpc('remove_member', { target_org: orgId, target_user: userId });
  if (error) throw error;
}

/** The signed-in person leaves the organisation. Refused to its only owner. */
export async function leaveOrganization(client: SupabaseClient, orgId: string): Promise<void> {
  const { error } = await client.rpc('leave_organization', { target_org: orgId });
  if (error) throw error;
}

/** Refused because they aren't in it: asked again after an answer that never arrived, they are out already. */
export const isOutAlready = (e: unknown): boolean => (e as { message?: unknown } | null)?.message === 'not a member of this organisation';

/** An owner makes someone an owner, or a member again. */
export async function setMemberRole(client: SupabaseClient, orgId: string, userId: string, role: MembershipRole): Promise<void> {
  const { error } = await client.rpc('set_member_role', { target_org: orgId, target_user: userId, new_role: role });
  if (error) throw error;
}

/** Closes an organisation in 30 days: an owner, typing its name. Everyone is out at once. Returns the day it is deleted. */
export async function closeOrganization(client: SupabaseClient, orgId: string, typedName: string): Promise<string> {
  const { data, error } = await client.rpc('close_organization', { target_org: orgId, typed_name: typedName });
  if (error) throw error;
  return data as string;
}

/** Whether what was typed is the organisation's name, as close_organization compares them. */
export const isItsName = (typed: string, name: string): boolean => typed.trim().toLowerCase() === name.trim().toLowerCase();

/** Any of its owners brings a closing organisation back as it was. */
export async function reopenOrganization(client: SupabaseClient, orgId: string): Promise<void> {
  const { error } = await client.rpc('reopen_organization', { target_org: orgId });
  if (error) throw error;
}

/** An organisation that is closing, as someone who was in it sees it. */
export interface ClosingOrganization extends Pick<MyOrganization, 'id' | 'name' | 'kind' | 'logoPath' | 'role'> {
  /** The day it is deleted for good. */
  closesOn: string;
}

/** The closing organisations the signed-in person was in, the first to go first. */
export async function myClosingOrganizations(client: SupabaseClient): Promise<ClosingOrganization[]> {
  const { data, error } = await client.rpc('my_closing_organizations');
  if (error) throw error;
  type Row = { id: string; name: string; kind: ClosingOrganization['kind']; logo_path: string | null; closes_on: string; role: MembershipRole };
  return ((data ?? []) as Row[]).map((r) => ({ id: r.id, name: r.name, kind: r.kind, logoPath: r.logo_path, closesOn: r.closes_on, role: r.role }));
}

/** The address that downloads everything an organisation has, in one ZIP, for 7 days. Whoever has it can open it. */
export async function exportAddress(client: SupabaseClient, engineUrl: string, orgId: string): Promise<string> {
  const { data, error } = await client.rpc('create_export_link', { target_org: orgId });
  if (error) throw error;
  return `${engineUrl}/exports/${data as string}`;
}

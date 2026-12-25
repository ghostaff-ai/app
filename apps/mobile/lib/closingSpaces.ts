import type { MyOrganization } from '@ghostaff/shared';
import type { ClosingOrganization } from '@ghostaff/shared/services';
import { closeOrganization, myClosingOrganizations, reopenOrganization } from '@ghostaff/shared/services';
import { fetchShared, peekCache, readsSettled, samePerson, useCached, writeCache } from './cache';
import { supabase } from './supabase';

// The spaces an owner closed, until the day they are deleted (docs/plans/ongoing/leave-and-export.md). Out
// of everyone's list, so read apart: whoever owned one may bring it back.

const KEY = 'closingSpaces';
const read = () => myClosingOrganizations(supabase);
const NONE: ClosingOrganization[] = [];

/** Those the person owned; `known` once an empty list means there are none. */
export function useClosingSpaces() {
  const { data, loading, error, reload } = useCached<ClosingOrganization[]>(KEY, read, NONE);
  return { mine: data.filter((o) => o.role === 'owner'), known: data.length > 0 || !loading, error, reload };
}

/** Reads them again, for every screen that shows them, never with an answer from before the change. */
export async function refreshClosingSpaces(): Promise<ClosingOrganization[]> {
  await readsSettled(KEY);
  return fetchShared(KEY, read);
}

// Both may be asked again after an answer that never arrived: the database refuses, and the list says it is done.

/** Closes a space, and shows it among the closing ones with the day the database gave. */
export async function closeSpace(space: MyOrganization, typedName: string): Promise<void> {
  const still = samePerson();
  let closesOn: string;
  try {
    closesOn = await closeOrganization(supabase, space.id, typedName);
  } catch (e) {
    const now = await refreshClosingSpaces().catch(() => []);
    if (now.some((o) => o.id === space.id)) return;
    throw e;
  }
  await readsSettled(KEY);
  if (!still()) return;
  const { id, name, kind, logoPath, role } = space;
  writeCache(KEY, [...(peekCache<ClosingOrganization[]>(KEY) ?? NONE).filter((o) => o.id !== id), { id, name, kind, logoPath, role, closesOn }]);
}

/** Brings a space back, or finds it no longer closing. */
export async function reopenSpace(id: string): Promise<void> {
  await reopenOrganization(supabase, id).catch(async (e: unknown) => {
    const now = await refreshClosingSpaces().catch(() => null);
    if (!now || now.some((o) => o.id === id)) throw e;
  });
}

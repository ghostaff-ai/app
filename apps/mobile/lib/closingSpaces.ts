import type { ClosingOrganization } from '@ghostaff/shared/services';
import { myClosingOrganizations } from '@ghostaff/shared/services';
import { fetchShared, useCached } from './cache';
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

/** Reads them again, for every screen that shows them: one has just closed or come back. */
export const refreshClosingSpaces = () => fetchShared(KEY, read);

import { deleteMyAccount, keepMyAccount, myAccountClosing } from '@ghostaff/shared/services';
import { clearCache, samePerson, useCached, writeCache } from './cache';
import { forgetDrafts } from './drafts';
import { forgetQueue } from './sendQueue';
import { supabase } from './supabase';
import { forgetUnsentNotes } from './unsentNotes';
import { forgetWallpapers } from './wallpaperStore';

// The signed-in person's account on its way out (docs/plans/ongoing/leave-and-export.md): the day it is
// deleted, which the way in reads ((app)/_layout.tsx) and the two screens change.

const KEY = 'accountClosing';
const read = () => myAccountClosing(supabase);

/** The day this account is deleted, or null; `known` once that can be told from «not yet read». */
export function useAccountClosing() {
  const { data, loading, error, reload } = useCached<string | null>(KEY, read, null);
  return { day: data, known: !!data || !loading, error, reload };
}

/** The day the account is deleted, asked after a refusal; undefined when that can't be read either. */
const dayNow = () => myAccountClosing(supabase).catch(() => undefined);

/**
 * Deletes the account in 30 days and forgets on this device what was theirs. Returns the day. Asked again after an
 * answer that never arrived, the database refuses: it is already closing, which is what was asked for.
 */
export async function closeAccount(userId: string): Promise<string> {
  const still = samePerson();
  const day = await deleteMyAccount(supabase).catch(async (e: unknown) => {
    const already = await dayNow();
    if (!already) throw e;
    return already;
  });
  // It is done: what fails to be forgotten here must not look like a refusal.
  await Promise.all([clearCache(), forgetDrafts(userId), forgetUnsentNotes(userId), forgetQueue(userId), forgetWallpapers(userId)]).catch(() => undefined);
  if (still()) writeCache(KEY, day);
  return day;
}

/** Brings it back, or finds it already back. Returns the spaces that don't: their names, null for one already gone. */
export async function reopenAccount(): Promise<(string | null)[]> {
  return keepMyAccount(supabase).catch(async (e: unknown) => {
    if ((await dayNow()) !== null) throw e;
    return [];
  });
}

/** Lets the way in go on, once the person's spaces have been read again. */
export const accountIsBack = () => writeCache<string | null>(KEY, null);

/** «22 de enero de 2027». */
export const longDay = (day: string | Date) => new Date(day).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });

/** The day it would be deleted if asked for now: the 30 days of the database. */
export const dayIfClosedNow = (now = new Date()) => new Date(now.getTime() + 30 * 86_400_000);
